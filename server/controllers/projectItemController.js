import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Customer from '#models/Customer.js'
import FinancialEvent from '#models/FinancialEvent.js'
import Invoice from '#models/Invoice.js'
import Project from '#models/Project.js'
import { consumeTicketAtomically, validateTicketForExecution } from '#modules/ticket/ticketGuard.js'
import { findPendingRenewalConflict } from '#modules/ticket/ticketValidators.js'
import { isAdminUser, isPastMonth } from '#domain/financeRules.js'
import { addVat, serviceCycleAmounts } from '#domain/financials.js'
import { buildAddedItemsInvoiceData, makeInvoiceNumber } from '#domain/invoice.js'
import {
  buildSupersededEventCopies,
  findChurnEventsOfPeriod,
  getActiveProjectEvents,
  recordLedgerEvents,
} from '#domain/ledger.js'
import { applyAutoStatus } from '#domain/projectAutoStatus.js'
import { calculateEndDate } from '#domain/serviceDates.js'
import { runExpirationReminders } from '#jobs/expirationReminderJob.js'
import { voidUncollectedInvoices } from '#services/invoiceVoidService.js'
import {
  executeRenewals,
  makeHttpError,
  recordDeferredTicketLink,
  removeRenewalFromInvoice,
} from '#services/projectItemInvoiceService.js'
import {
  RENEW_DURATION_ERROR,
  SERVICE_ITEM_FIELDS,
  isValidRenewDuration,
  loadProjectAndItem,
  pick,
  readReason,
  resolveCatalogItems,
  respondWithProject,
  validateServiceAndVendorRefs,
} from '#services/projectService.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { SYSTEM_ACTOR_NAME } from '#utils/constants.js'
import { formatDate, formatVND, unitLabel } from '#utils/format.js'
import { fail } from '#utils/response.js'

const DUPLICATE_ADD_WINDOW_MS = 10 * 1000

const buildPendingAddKey = (items = []) =>
  items
    .map(
      (item) =>
        `${String(item?.packageId || '')}|${String(item?.packageName || '')}|${Number(item?.duration || 0)}`
    )
    .sort()
    .join(';')

// POST /projects/:id/items   body: { items: [...], reason? }
const addServiceItems = asyncHandler(async (req, res) => {
  const project = await Project.findOne({ _id: req.params.id, archivedAt: null })
  if (!project) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
  if (project.status === 'DRAFT') {
    return fail(
      res,
      StatusCodes.CONFLICT,
      'Dự án đang chờ thanh toán hóa đơn ban đầu, hãy xác nhận thu tiền kích hoạt dự án trước khi thêm gói dịch vụ mới.'
    )
  }
  if (project.status === 'CANCELLED') {
    return fail(res, StatusCodes.BAD_REQUEST, 'Dự án đã hủy, không thể thêm gói dịch vụ mới')
  }

  const customer = await Customer.findById(project.customerId)
  if (!customer) return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng của dự án')

  const rawItems = Array.isArray(req.body?.items) ? req.body.items : req.body?.serviceItems
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Cần chọn ít nhất một gói dịch vụ để thêm')
  }

  const now = new Date()
  const reason = readReason(req.body)
  const picked = []
  for (const rawItem of rawItems) {
    const item = pick(rawItem, SERVICE_ITEM_FIELDS)
    const packageName = typeof item.packageName === 'string' ? item.packageName.trim() : ''
    const start = item.startDate ? new Date(item.startDate) : now
    if (Number.isNaN(start.getTime())) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Thông tin gói dịch vụ thêm mới không hợp lệ')
    }
    picked.push({ ...item, packageName, startDate: start })
  }

  const catalog = await resolveCatalogItems(picked)
  if (catalog.error) return fail(res, StatusCodes.BAD_REQUEST, catalog.error)

  const projectedItems = catalog.items.map((item) => ({
    ...item,
    _id: new mongoose.Types.ObjectId(),
    isInitial: false,
    startDate: now,
    endDate: calculateEndDate(now, Number(item.duration), item.durationUnit),
    status: 'ACTIVE',
    reminder30SentAt: null,
  }))

  const refError = await validateServiceAndVendorRefs(projectedItems)
  if (refError) return fail(res, StatusCodes.BAD_REQUEST, refError)

  const validatedTicket = await validateTicketForExecution({
    ticketId: req.body?.ticketId,
    expectedType: 'SERVICE_ADD',
    customerId: project.customerId,
    projectId: project._id,
    actorUser: req.user,
    overrideTicket: req.body?.overrideTicket === true,
    overrideReason: req.body?.overrideReason,
    operation: {
      items: projectedItems.map((item) => ({
        packageId: item.packageId,
        packageName: item.packageName,
        duration: Number(item.duration),
      })),
    },
  })

  const recentlyApplied = projectedItems.find((next) =>
    project.serviceItems.some(
      (item) =>
        item.isInitial === false &&
        now - item._id.getTimestamp() < DUPLICATE_ADD_WINDOW_MS &&
        String(item.packageId) === String(next.packageId) &&
        item.packageName === next.packageName &&
        Number(item.duration) === Number(next.duration)
    )
  )
  if (recentlyApplied) {
    return fail(
      res,
      StatusCodes.CONFLICT,
      `Gói "${recentlyApplied.packageName}" vừa được thêm, vui lòng tải lại trang để kiểm tra`
    )
  }

  const pendingItems = projectedItems.map((item) => ({
    serviceItemId: String(item._id),
    serviceId: String(item.serviceId),
    vendorId: String(item.vendorId),
    packageId: item.packageId ? String(item.packageId) : null,
    packageName: item.packageName,
    duration: Number(item.duration),
    durationUnit: item.durationUnit,
    costPrice: Number(item.costPrice ?? 0),
    sellingPrice: Number(item.sellingPrice ?? 0),
    vatRate: Number(item.vatRate ?? 0),
  }))
  const targetKey = buildPendingAddKey(pendingItems)

  let issuedInvoice = null
  try {
    await mongoose.connection.transaction(async (session) => {
      const lockedProject = await Project.findOneAndUpdate(
        { _id: project._id, __v: project.__v, archivedAt: null },
        { $inc: { __v: 1 } },
        { session, returnDocument: 'after' }
      )
      if (!lockedProject) {
        throw makeHttpError(
          StatusCodes.CONFLICT,
          'Dự án vừa được người khác cập nhật, vui lòng tải lại trang để kiểm tra.'
        )
      }
      if (lockedProject.status === 'DRAFT' || lockedProject.status === 'CANCELLED') {
        throw makeHttpError(
          StatusCodes.CONFLICT,
          'Trạng thái dự án đã thay đổi, không thể tạo hóa đơn thêm gói.'
        )
      }

      const recentInvoices = await Invoice.find({
        projectId: lockedProject._id,
        paymentStatus: { $in: ['DRAFT', 'UNPAID'] },
        appliedAt: null,
        'pendingAction.type': 'SERVICE_ADD',
        createdAt: { $gte: new Date(now.getTime() - DUPLICATE_ADD_WINDOW_MS) },
      })
        .select('invoiceNumber pendingAction.items')
        .session(session)
        .lean()
      const duplicateInv = recentInvoices.find(
        (inv) => buildPendingAddKey(inv.pendingAction?.items || []) === targetKey
      )
      if (duplicateInv) {
        throw makeHttpError(
          StatusCodes.CONFLICT,
          `Yêu cầu thêm gói vừa tạo hóa đơn ${duplicateInv.invoiceNumber}, vui lòng tải lại trang để kiểm tra.`
        )
      }

      const invoice = new Invoice(
        buildAddedItemsInvoiceData(lockedProject, customer, projectedItems, now)
      )
      invoice.invoiceNumber = makeInvoiceNumber(invoice._id, now)
      invoice.sourceTicketId = validatedTicket?._id ?? null
      invoice.pendingAction = {
        type: 'SERVICE_ADD',
        ticketId: validatedTicket ? String(validatedTicket._id) : null,
        ticketNumber: validatedTicket?.ticketNumber || null,
        items: pendingItems,
      }
      await invoice.save({ session })
      issuedInvoice = invoice

      await recordDeferredTicketLink({
        ticket: validatedTicket,
        invoice,
        actorUser: req.user,
        now,
        session,
      })

      const addOverride = validatedTicket?.$locals?.ticketOverride
      await recordAuditLog({
        session,
        req,
        action: 'SERVICE_ITEM_ADD',
        targetType: 'Project',
        targetId: lockedProject._id,
        targetName: lockedProject.projectName,
        summary: `Xuất hóa đơn thêm ${projectedItems.length} gói dịch vụ mới cho dự án "${lockedProject.projectName}" (chờ thanh toán)`,
        reason: reason || null,
        details: {
          deferred: true,
          projectName: lockedProject.projectName,
          itemCount: projectedItems.length,
          invoiceNumber: invoice.invoiceNumber,
          ...(validatedTicket
            ? { ticketId: validatedTicket._id, ticketNumber: validatedTicket.ticketNumber }
            : {}),
          ...(addOverride ? { ticketOverride: addOverride } : {}),
          changes: projectedItems.map(
            (item) =>
              `${item.packageName}: ${item.duration} ${unitLabel(item.durationUnit)}, ` +
              `${formatVND(Number(item.sellingPrice || 0))}/đơn vị`
          ),
        },
      })
    })
  } catch (error) {
    if (error?.status === StatusCodes.CONFLICT || error?.statusCode === StatusCodes.CONFLICT) {
      return fail(res, StatusCodes.CONFLICT, error.message)
    }
    throw error
  }

  return respondWithProject(res, project._id, StatusCodes.OK, {
    deferred: true,
    invoice: {
      _id: issuedInvoice._id,
      invoiceNumber: issuedInvoice.invoiceNumber,
      total: issuedInvoice.total,
      paymentStatus: issuedInvoice.paymentStatus,
      pendingActionType: 'SERVICE_ADD',
    },
  })
})

// DELETE /projects/:id/items/:itemId/renewals/:renewalId   body: { reason }
const removeItemRenewal = asyncHandler(async (req, res) => {
  if (!isAdminUser(req.user)) {
    return fail(res, StatusCodes.FORBIDDEN, 'Chỉ quản trị viên mới được xóa lần gia hạn.')
  }
  const reason = readReason(req.body)
  if (!reason) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng nhập lý do xóa lần gia hạn (sửa nhập nhầm).')
  }

  const found = await loadProjectAndItem(req, res)
  if (!found) return
  const { project, item } = found

  const renewal = item.renewals.id(req.params.renewalId)
  if (!renewal) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy lần gia hạn của gói')

  const latest = item.renewals[item.renewals.length - 1]
  if (String(latest._id) !== String(renewal._id)) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      'Chỉ xóa được lần gia hạn gần nhất của gói. Hãy xóa các lần gia hạn sau trước.'
    )
  }
  if (!renewal.previousEndDate) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      'Lần gia hạn này thiếu dữ liệu hạn cũ nên không thể hoàn tác tự động'
    )
  }

  const customer = await Customer.findById(project.customerId)
  if (!customer) return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng của dự án')

  const now = new Date()
  const updatedBy = req.user?.displayName || SYSTEM_ACTOR_NAME
  const itemId = String(item._id)
  const lineId = `${itemId}:renewal:${String(renewal._id)}`
  const activeEvents = await getActiveProjectEvents(project._id)
  const renewalEvent = activeEvents.find(
    (event) => event.eventType === 'RENEWAL' && event.lines?.some((line) => line.lineId === lineId)
  )

  const previousEnd = new Date(renewal.previousEndDate)
  const newEnd = new Date(item.endDate)
  const churnRecorded = activeEvents.some(
    (event) =>
      event.eventType === 'CHURN' &&
      String(event.serviceItemId) === itemId &&
      event.previousEndDate &&
      new Date(event.previousEndDate).getTime() === previousEnd.getTime()
  )
  const addedTotal = Math.round(addVat(serviceCycleAmounts(renewal).revenue, renewal.vatRate))
  const packageName = item.packageName
  const duration = renewal.duration
  const unit = item.durationUnit

  if (renewalEvent && isPastMonth(renewalEvent.occurredAt, now) && !isAdminUser(req.user)) {
    return fail(res, StatusCodes.FORBIDDEN, 'Số liệu tháng trước đã khóa, chỉ quản trị viên được sửa.')
  }

  const removedRenewal = renewal.toObject()
  item.renewals.pull(renewal._id)
  item.endDate = previousEnd
  item.status = previousEnd <= now && churnRecorded ? 'EXPIRED' : 'ACTIVE'
  item.reminders = []
  item.reminder30SentAt = null
  if (removedRenewal.previousCancelRequestedAt && !item.cancelAtEnd) {
    item.cancelRequestedAt = removedRenewal.previousCancelRequestedAt
    item.cancelReason = removedRenewal.previousCancelReason
    if (item.status === 'EXPIRED') item.status = 'CANCELLED'
    else item.cancelAtEnd = true
  }

  project.history.push({
    updatedBy,
    summary: `Xóa lần gia hạn gói ${packageName}`,
    changes: [
      {
        detail:
          `Xóa lần gia hạn thêm ${duration} ${unitLabel(unit)}: ` +
          `hết hạn ${formatDate(newEnd)} → ${formatDate(previousEnd)}, ` +
          `trừ ${formatVND(addedTotal)} (gồm VAT ${removedRenewal.vatRate}%) khỏi tổng thu`,
        reason,
      },
    ],
  })
  const transition = applyAutoStatus(project, now)

  let invoiceResult = null
  await mongoose.connection.transaction(async (session) => {
    await project.save({ session })

    const staleChurns = findChurnEventsOfPeriod(activeEvents, itemId, [newEnd])
    if (staleChurns.length > 0) {
      const copies = buildSupersededEventCopies(
        staleChurns,
        {
          projectId: project._id,
          projectName: project.projectName,
          customerId: project.customerId,
          customerName: customer.fullName,
        },
        new Map(staleChurns.map((event) => [String(event._id), { lines: [] }]))
      )
      await FinancialEvent.insertMany(
        copies.map((copy) => ({
          ...copy,
          eventType: 'ADJUSTMENT',
          isInitial: false,
          invoiceId: null,
          serviceItemId: null,
          previousEndDate: null,
        })),
        { session }
      )
    }

    if (!renewalEvent) {
      throw makeHttpError(StatusCodes.CONFLICT, 'Không tìm thấy sự kiện gia hạn; không thể hoàn tác')
    }
    if (isPastMonth(renewalEvent.occurredAt, now)) {
      const moneyFields = [
        'grossRevenue',
        'revenue',
        'cost',
        'discountGross',
        'discountExVat',
        'discountVat',
      ]
      const reversalLines = (renewalEvent.lines || []).map((line) => {
        const reversed = { ...line }
        for (const field of moneyFields) reversed[field] = -Number(line[field] || 0)
        return reversed
      })
      await recordLedgerEvents(
        [
          {
            eventType: 'ADJUSTMENT',
            isInitial: false,
            occurredAt: now,
            customerId: renewalEvent.customerId ?? project.customerId,
            lines: reversalLines,
          },
        ],
        {
          projectId: project._id,
          projectName: project.projectName,
          leadId: renewalEvent.leadId ?? project.leadId,
          customerName: customer.fullName,
          invoiceId: renewalEvent.invoiceId ?? null,
        },
        session
      )
    } else {
      const [copy] = buildSupersededEventCopies(
        [renewalEvent],
        {
          projectId: project._id,
          projectName: project.projectName,
          customerId: project.customerId,
          customerName: customer.fullName,
        },
        new Map([[String(renewalEvent._id), { lines: [] }]])
      )
      await FinancialEvent.insertMany(
        [
          {
            ...copy,
            eventType: 'ADJUSTMENT',
            isInitial: false,
            invoiceId: null,
            serviceItemId: null,
            previousEndDate: null,
          },
        ],
        { session }
      )
    }

    if (!renewalEvent.invoiceId) {
      throw makeHttpError(StatusCodes.CONFLICT, 'Lần gia hạn thiếu hóa đơn; không thể hoàn tác')
    }
    invoiceResult = await removeRenewalFromInvoice({
      invoiceId: renewalEvent.invoiceId,
      item: { _id: item._id, packageName },
      renewal: removedRenewal,
      project,
      reason,
      req,
      now,
      session,
    })

    if (transition?.to === 'CANCELLED') {
      await voidUncollectedInvoices({ project, customerName: customer.fullName, now, session })
    }
    await recordAuditLog({
      session,
      req,
      action: 'SERVICE_ITEM_RENEWAL_REMOVE',
      targetType: 'Project',
      targetId: project._id,
      targetName: `${project.projectName} / ${packageName}`,
      summary: `Xóa lần gia hạn gói "${packageName}" (${duration} ${unitLabel(unit)})`,
      reason: reason || null,
      details: {
        itemId: item._id,
        packageName,
        durationRemoved: duration,
        durationUnit: unit,
        restoredEndDate: previousEnd,
        removedEndDate: newEnd,
        removedTotal: addedTotal,
        sellingPrice: removedRenewal.sellingPrice,
        ...(invoiceResult ? { invoice: invoiceResult } : {}),
      },
    })
  })

  return respondWithProject(res, project._id)
})

const renewServiceItem = asyncHandler(async (req, res) => {
  const found = await loadProjectAndItem(req, res)
  if (!found) return
  const { project, item } = found
  const customer = await Customer.findById(project.customerId)
  if (!customer) return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng của dự án')
  if (item.status === 'CANCELLED') {
    return fail(res, StatusCodes.BAD_REQUEST, 'Gói đã bị hủy, không thể gia hạn')
  }
  const duration = Number(req.body.duration)
  if (!isValidRenewDuration(duration)) return fail(res, StatusCodes.BAD_REQUEST, RENEW_DURATION_ERROR)
  return executeRenewals(req, res, { project, customer, entries: [{ item, duration }] })
})

const renewServiceItems = asyncHandler(async (req, res) => {
  const project = await Project.findOne({ _id: req.params.id, archivedAt: null })
  if (!project) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
  const customer = await Customer.findById(project.customerId)
  if (!customer) return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng của dự án')

  const requestedItems = req.body.items
  if (!Array.isArray(requestedItems) || requestedItems.length === 0) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Cần chọn ít nhất một gói để gia hạn')
  }

  const seenItemIds = new Set()
  const entries = []
  for (const requested of requestedItems) {
    const itemId = String(requested?.itemId || '')
    const duration = Number(requested?.duration)
    if (!itemId || seenItemIds.has(itemId)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Danh sách gói gia hạn không hợp lệ')
    }
    seenItemIds.add(itemId)
    if (!isValidRenewDuration(duration)) return fail(res, StatusCodes.BAD_REQUEST, RENEW_DURATION_ERROR)

    const item = project.serviceItems.id(itemId)
    if (!item) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy gói dịch vụ trong dự án')
    if (item.status === 'CANCELLED') {
      return fail(res, StatusCodes.BAD_REQUEST, `Gói "${item.packageName}" đã bị hủy, không thể gia hạn`)
    }
    entries.push({ item, duration })
  }

  return executeRenewals(req, res, { project, customer, entries })
})

const cancelServiceItem = asyncHandler(async (req, res) => {
  const found = await loadProjectAndItem(req, res)
  if (!found) return
  const { project, item } = found

  const isExpired = item.status === 'EXPIRED'
  if (!['ACTIVE', 'EXPIRING_SOON', 'EXPIRED'].includes(item.status)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Chỉ hủy được gói đang sử dụng hoặc đã hết hạn')
  }
  if (!isExpired && item.cancelAtEnd) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Gói này đã được báo hủy rồi')
  }

  const validatedTicket = await validateTicketForExecution({
    ticketId: req.body?.ticketId,
    expectedType: 'SERVICE_CANCEL',
    customerId: project.customerId,
    projectId: project._id,
    expectedAction: 'CANCEL',
    actorUser: req.user,
    overrideTicket: req.body?.overrideTicket === true,
    overrideReason: req.body?.overrideReason,
    operation: { itemId: item._id, packageName: item.packageName },
  })
  const ticketOverride = validatedTicket?.$locals?.ticketOverride ?? null

  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : ''
  const now = new Date()
  item.cancelRequestedAt = now
  item.cancelReason = reason
  if (isExpired) {
    item.status = 'CANCELLED'
    item.cancelAtEnd = false
  } else {
    item.cancelAtEnd = true
  }

  project.history.push({
    updatedBy: req.user?.displayName || SYSTEM_ACTOR_NAME,
    summary: `Hủy gói ${item.packageName}`,
    changes: [
      {
        detail: isExpired
          ? 'Gói đã hết hạn và được xác nhận hủy'
          : `Gói vẫn hoạt động đến ${formatDate(item.endDate)}, sau đó sẽ bị hủy và không nhắc gia hạn`,
        reason,
      },
    ],
  })

  const transition = applyAutoStatus(project)
  try {
    await mongoose.connection.transaction(async (session) => {
      const renewConflict = await findPendingRenewalConflict({
        project,
        itemIds: [item._id],
        session,
      })
      if (renewConflict) throw makeHttpError(StatusCodes.CONFLICT, renewConflict)

      await project.save({ session })
      let voidedInvoices = []
      if (transition?.to === 'CANCELLED') {
        const customer = await Customer.findById(project.customerId)
          .select('fullName')
          .session(session)
          .lean()
        voidedInvoices = await voidUncollectedInvoices({
          project,
          customerName: customer?.fullName,
          now,
          session,
        })
      }
      const consumedTicket = validatedTicket
        ? await consumeTicketAtomically({
            ticketId: validatedTicket._id,
            expectedType: 'SERVICE_CANCEL',
            customerId: project.customerId,
            projectId: project._id,
            expectedAction: 'CANCEL',
            usedForType: 'Project',
            usedForId: project._id,
            actorUser: req.user,
            summary: `Đã ghi nhận hủy gói "${item.packageName}" thuộc dự án "${project.projectName}".`,
            override: ticketOverride,
            session,
            now,
          })
        : null
      await recordAuditLog({
        req,
        session,
        action: 'SERVICE_ITEM_CANCEL',
        targetType: 'Project',
        targetId: project._id,
        targetName: `${project.projectName} / ${item.packageName}`,
        summary: `Yêu cầu hủy gói "${item.packageName}" thuộc dự án "${project.projectName}"`,
        reason: reason || null,
        details: {
          itemId: item._id,
          packageName: item.packageName,
          effectiveEndDate: item.endDate,
          cancelAtEnd: item.cancelAtEnd,
          cancelledNow: isExpired,
          ...(voidedInvoices.length > 0 ? { voidedInvoices } : {}),
          ...(consumedTicket
            ? {
                ticketId: consumedTicket._id,
                ticketNumber: consumedTicket.ticketNumber,
                ...(ticketOverride ? { ticketOverride } : {}),
              }
            : {}),
        },
      })
    })
  } catch (error) {
    if (error?.status === StatusCodes.CONFLICT || error?.statusCode === StatusCodes.CONFLICT) {
      return fail(res, StatusCodes.CONFLICT, error.message)
    }
    throw error
  }
  return respondWithProject(res, project._id)
})

const undoCancelServiceItem = asyncHandler(async (req, res) => {
  const found = await loadProjectAndItem(req, res)
  if (!found) return
  const { project, item } = found

  if (!item.cancelAtEnd || !['ACTIVE', 'EXPIRING_SOON'].includes(item.status)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Gói này không có yêu cầu hủy để bỏ')
  }

  const validatedTicket = await validateTicketForExecution({
    ticketId: req.body?.ticketId,
    expectedType: 'SERVICE_CANCEL',
    customerId: project.customerId,
    projectId: project._id,
    expectedAction: 'UNDO_CANCEL',
    actorUser: req.user,
    overrideTicket: req.body?.overrideTicket === true,
    overrideReason: req.body?.overrideReason,
    operation: { itemId: item._id, packageName: item.packageName },
  })
  const ticketOverride = validatedTicket?.$locals?.ticketOverride ?? null

  item.cancelAtEnd = false
  item.cancelRequestedAt = null
  item.cancelReason = ''

  const now = new Date()
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : ''
  project.history.push({
    updatedBy: req.user?.displayName || SYSTEM_ACTOR_NAME,
    summary: `Bỏ yêu cầu hủy gói ${item.packageName}`,
    changes: [
      {
        detail: `Gói tiếp tục được nhắc hạn bình thường (hết hạn ${formatDate(item.endDate)})`,
        reason,
      },
    ],
  })

  await mongoose.connection.transaction(async (session) => {
    await project.save({ session })
    const consumedTicket = validatedTicket
      ? await consumeTicketAtomically({
          ticketId: validatedTicket._id,
          expectedType: 'SERVICE_CANCEL',
          customerId: project.customerId,
          projectId: project._id,
          expectedAction: 'UNDO_CANCEL',
          usedForType: 'Project',
          usedForId: project._id,
          actorUser: req.user,
          summary: `Đã bỏ yêu cầu hủy gói "${item.packageName}" thuộc dự án "${project.projectName}".`,
          override: ticketOverride,
          session,
          now,
        })
      : null
    await recordAuditLog({
      req,
      session,
      action: 'SERVICE_ITEM_UNDO_CANCEL',
      targetType: 'Project',
      targetId: project._id,
      targetName: `${project.projectName} / ${item.packageName}`,
      summary: `Bỏ yêu cầu hủy gói "${item.packageName}" thuộc dự án "${project.projectName}"`,
      reason: reason || null,
      details: {
        itemId: item._id,
        packageName: item.packageName,
        endDate: item.endDate,
        cancelAtEnd: false,
        ...(consumedTicket
          ? {
              ticketId: consumedTicket._id,
              ticketNumber: consumedTicket.ticketNumber,
              ...(ticketOverride ? { ticketOverride } : {}),
            }
          : {}),
      },
    })
  })
  return respondWithProject(res, project._id)
})

const runReminderCheck = asyncHandler(async (req, res) => {
  const run = await runExpirationReminders()
  if (run.locked) {
    return fail(res, StatusCodes.CONFLICT, 'Đang có một lượt quét hạn chạy, vui lòng thử lại sau')
  }
  const s = run.result
  const parts = [
    `Đã gửi ${s.sent} email (nhắc ${s.sentItems} gói)`,
    s.failed && `${s.failed} gói gửi lỗi`,
    s.projectFailed && `${s.projectFailed} dự án xử lý lỗi (xem log)`,
    s.alreadySent && `${s.alreadySent} gói đã nhắc mốc này rồi`,
    s.notYet && `${s.notYet} gói chưa đến hạn nhắc (còn hơn 30 ngày)`,
    s.noEmail && `${s.noEmail} gói bỏ qua vì khách chưa có email`,
    s.scheduledCancel && `${s.scheduledCancel} gói đã báo hủy nên không nhắc`,
    s.expired && `${s.expired} gói chuyển sang hết hạn`,
    s.cancelled && `${s.cancelled} gói được hủy do đến hạn`,
    s.paused &&
      `${s.paused} dự án bị tạm dừng (${s.pausedMailed} mail đã gửi` +
        `${s.pausedNoEmail ? `, ${s.pausedNoEmail} khách chưa có email` : ''}` +
        `${s.pausedMailFailed ? `, ${s.pausedMailFailed} mail lỗi` : ''})`,
    s.resumed && `${s.resumed} dự án được kích hoạt lại`,
    s.autoCancelled && `${s.autoCancelled} dự án tự chuyển sang đã hủy`,
  ].filter(Boolean)

  return res.status(StatusCodes.OK).json({
    success: true,
    message: parts.join(', '),
    data: s,
  })
})

export {
  addServiceItems,
  renewServiceItem,
  renewServiceItems,
  removeItemRenewal,
  cancelServiceItem,
  undoCancelServiceItem,
  runReminderCheck,
}
