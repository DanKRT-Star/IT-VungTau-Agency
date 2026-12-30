import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Project from '#models/Project.js'
import Customer from '#models/Customer.js'
import Invoice from '#models/Invoice.js'
import InvoiceAdjustment from '#models/InvoiceAdjustment.js'
import FinancialEvent from '#models/FinancialEvent.js'
import { isAdminUser, isPastMonth } from '#domain/financeRules.js'
import { runExpirationReminders } from '#jobs/expirationReminderJob.js'
import { fail } from '#utils/response.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { lockInvoice } from '#domain/invoiceLock.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import {
  buildAddedItemsInvoiceData,
  buildBatchRenewalInvoiceData,
  buildInvoiceAdjustment,
  isRenewalInvoiceLine,
  makeAdjustmentNumber,
  makeInvoiceNumber,
  sumInvoiceLines,
} from '#domain/invoice.js'
import { addVat, createServiceSaleEvent, serviceCycleAmounts } from '#domain/financials.js'
import {
  buildSupersededEventCopies,
  findChurnEventsOfPeriod,
  getActiveProjectEvents,
  recordLedgerEvents,
} from '#domain/ledger.js'
import { applyAutoStatus } from '#domain/projectAutoStatus.js'
import { calculateEndDate } from '#domain/serviceDates.js'
import { formatDate, formatVND, unitLabel } from '#utils/format.js'
import { SYSTEM_ACTOR_NAME } from '#utils/constants.js'
import {
  consumeTicketAtomically,
  validateTicketForExecution,
} from '#modules/ticket/ticketGuard.js'
import { voidUncollectedInvoices } from '#services/invoiceVoidService.js'
import {
  RENEW_DURATION_ERROR,
  SERVICE_ITEM_FIELDS,
  applyRenewal,
  isDuplicateRenewal,
  isValidRenewDuration,
  loadProjectAndItem,
  pick,
  readReason,
  resolveCatalogItems,
  resolveRenewalPricing,
  respondWithProject,
  validateServiceAndVendorRefs,
} from '#services/projectService.js'

// Gia hạn một hoặc nhiều gói trong cùng một lần: cập nhật gói, sinh sự kiện tài chính và hóa đơn gia hạn,
// lưu trong một transaction rồi ghi audit từng gói.
const executeRenewals = async (req, res, { project, customer, entries }) => {
  const now = new Date()
  const reason = readReason(req.body)
  const updatedBy = req.user?.displayName || SYSTEM_ACTOR_NAME
  const duplicated = entries.find(({ item, duration }) => isDuplicateRenewal(item, duration, now))
  if (duplicated) {
    return fail(
      res,
      StatusCodes.CONFLICT,
      `Gói "${duplicated.item.packageName}" vừa được gia hạn, vui lòng tải lại trang để kiểm tra`
    )
  }

  const validatedTicket = await validateTicketForExecution({
    ticketId: req.body?.ticketId,
    expectedType: 'SERVICE_RENEW',
    customerId: project.customerId,
    projectId: project._id,
    actorUser: req.user,
    overrideTicket: req.body?.overrideTicket === true,
    overrideReason: req.body?.overrideReason,
    operation: {
      items: entries.map(({ item, duration }) => ({
        itemId: item._id,
        packageName: item.packageName,
        duration: Number(duration),
      })),
    },
  })
  const ticketOverride = validatedTicket?.$locals?.ticketOverride ?? null

  // Gia hạn tính theo giá hiện hành của gói trong danh mục, không dùng giá lúc mua
  const pricings = await Promise.all(entries.map(({ item }) => resolveRenewalPricing(item)))
  const results = entries.map(({ item, duration }, index) =>
    applyRenewal(project, item, duration, now, reason, updatedBy, pricings[index])
  )

  applyAutoStatus(project)
  const invoice = new Invoice(
    buildBatchRenewalInvoiceData(
      project,
      customer,
      results.map(({ item, renewal }) => ({ item, renewal })),
      now
    )
  )
  invoice.invoiceNumber = makeInvoiceNumber(invoice._id, now)
  // Dự án còn chờ thu tiền thì hóa đơn gia hạn cũng là nháp (khớp với addServiceItems)
  if (project.status === 'DRAFT') invoice.paymentStatus = 'DRAFT'
  await mongoose.connection.transaction(async (session) => {
    await project.save({ session })
    await invoice.save({ session })
    const consumedTicket = validatedTicket
      ? await consumeTicketAtomically({
          ticketId: validatedTicket._id,
          expectedType: 'SERVICE_RENEW',
          customerId: project.customerId,
          projectId: project._id,
          usedForType: 'Project',
          usedForId: project._id,
          actorUser: req.user,
          summary: `Đã gia hạn ${results.length} gói dịch vụ thuộc dự án "${project.projectName}" (hóa đơn ${invoice.invoiceNumber}).`,
          override: ticketOverride,
          session,
          now,
        })
      : null
    await recordLedgerEvents(
      results.map((result) => result.event),
      {
        projectId: project._id,
        projectName: project.projectName,
        leadId: project.leadId,
        customerName: customer.fullName,
        invoiceId: invoice._id, // một hóa đơn gia hạn chung cho cả lô
      },
      session
    )

  for (const result of results) {
    await recordAuditLog({
      req,
      session,
      action: 'SERVICE_ITEM_RENEW',
      targetType: 'Project',
      targetId: project._id,
      targetName: `${project.projectName} / ${result.item.packageName}`,
      summary: `Gia hạn gói "${result.item.packageName}" thêm ${result.duration} ${unitLabel(result.item.durationUnit)}`,
      reason: reason || null,
      details: {
        itemId: result.item._id,
        packageName: result.item.packageName,
        durationAdded: result.duration,
        durationUnit: result.item.durationUnit,
        previousEndDate: result.previousEnd,
        newEndDate: result.newEnd,
        addedTotal: result.addedTotal,
        vatRate: result.renewal.vatRate,
        sellingPrice: result.renewal.sellingPrice,
        invoiceNumber: invoice.invoiceNumber,
        ...(consumedTicket
          ? {
              ticketId: consumedTicket._id,
              ticketNumber: consumedTicket.ticketNumber,
              ...(ticketOverride ? { ticketOverride } : {}),
            }
          : {}),
      },
    })
  }
  })

  return respondWithProject(res, project._id)
}

const DUPLICATE_ADD_WINDOW_MS = 10 * 1000

// POST /projects/:id/items   body: { items: [...], reason? }
const addServiceItems = asyncHandler(async (req, res) => {
  const project = await Project.findOne({ _id: req.params.id, archivedAt: null })
  if (!project) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
  if (project.status === 'CANCELLED') {
    return fail(res, StatusCodes.BAD_REQUEST, 'Dự án đã hủy, không thể thêm gói dịch vụ mới')
  }

  const customer = await Customer.findById(project.customerId)
  if (!customer) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng của dự án')
  }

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

  // Giá, nhà cung cấp và kỳ tính lấy từ danh mục, không nhận từ client
  const catalog = await resolveCatalogItems(picked)
  if (catalog.error) {
    return fail(res, StatusCodes.BAD_REQUEST, catalog.error)
  }
  const normalizedItems = catalog.items.map((item) => ({
    ...item,
    isInitial: false,
    endDate: calculateEndDate(item.startDate, Number(item.duration), item.durationUnit),
    status: 'ACTIVE',
    reminder30SentAt: null,
  }))

  const refError = await validateServiceAndVendorRefs(normalizedItems)
  if (refError) {
    return fail(res, StatusCodes.BAD_REQUEST, refError)
  }

  const validatedTicket = await validateTicketForExecution({
    ticketId: req.body?.ticketId,
    expectedType: 'SERVICE_ADD',
    customerId: project.customerId,
    projectId: project._id,
    actorUser: req.user,
    overrideTicket: req.body?.overrideTicket === true,
    overrideReason: req.body?.overrideReason,
    operation: {
      items: normalizedItems.map((item) => ({
        packageId: item.packageId,
        packageName: item.packageName,
        duration: Number(item.duration),
      })),
    },
  })
  const ticketOverride = validatedTicket?.$locals?.ticketOverride ?? null

  // Bấm đúp / gửi lại: cùng gói, cùng tên, cùng thời lượng vừa được thêm vài giây trước
  const duplicated = normalizedItems.find((next) =>
    project.serviceItems.some(
      (item) =>
        item.isInitial === false &&
        now - item._id.getTimestamp() < DUPLICATE_ADD_WINDOW_MS &&
        String(item.packageId) === String(next.packageId) &&
        item.packageName === next.packageName &&
        Number(item.duration) === Number(next.duration)
    )
  )
  if (duplicated) {
    return fail(
      res,
      StatusCodes.CONFLICT,
      `Gói "${duplicated.packageName}" vừa được thêm, vui lòng tải lại trang để kiểm tra`
    )
  }

  const startIndex = project.serviceItems.length
  project.serviceItems.push(...normalizedItems)
  const addedItems = project.serviceItems.slice(startIndex)

  applyAutoStatus(project, now)
  const updatedBy = req.user?.displayName || SYSTEM_ACTOR_NAME
  project.history.push({
    updatedBy,
    summary:
      addedItems.length === 1
        ? `Thêm gói ${addedItems[0].packageName}`
        : `Thêm ${addedItems.length} gói dịch vụ mới`,
    changes: addedItems.map((item) => {
      const gross = Math.round(addVat(serviceCycleAmounts(item).revenue, item.vatRate))
      return {
        detail:
          `Thêm gói ${item.packageName} (${item.duration} ${unitLabel(item.durationUnit)}, ` +
          `${formatVND(Number(item.sellingPrice || 0))}/đơn vị, cộng thêm ${formatVND(gross)} gồm VAT ${item.vatRate}%)`,
        reason,
      }
    }),
  })

  const invoice = new Invoice(buildAddedItemsInvoiceData(project, customer, addedItems, now))
  invoice.invoiceNumber = makeInvoiceNumber(invoice._id, now)
  // Dự án còn chờ thu tiền thì hóa đơn gói thêm cũng là nháp
  if (project.status === 'DRAFT') invoice.paymentStatus = 'DRAFT'
  const saleEvents = addedItems.map((item) => {
    const event = createServiceSaleEvent(item, project.customerId, now)
    event.invoiceId = invoice._id
    return event
  })

  await mongoose.connection.transaction(async (session) => {
    await project.save({ session })
    await invoice.save({ session })
    const consumedTicket = validatedTicket
      ? await consumeTicketAtomically({
          ticketId: validatedTicket._id,
          expectedType: 'SERVICE_ADD',
          customerId: project.customerId,
          projectId: project._id,
          usedForType: 'Project',
          usedForId: project._id,
          actorUser: req.user,
          summary: `Đã thêm ${addedItems.length} gói dịch vụ mới vào dự án "${project.projectName}" (hóa đơn ${invoice.invoiceNumber}).`,
          override: ticketOverride,
          session,
          now,
        })
      : null
    await recordLedgerEvents(
      saleEvents,
      {
        projectId: project._id,
        projectName: project.projectName,
        leadId: project.leadId,
        customerName: customer.fullName,
        invoiceId: invoice._id,
      },
      session
    )
    await recordAuditLog({
      session,
      req,
      action: 'SERVICE_ITEM_ADD',
      targetType: 'Project',
      targetId: project._id,
      targetName: project.projectName,
      summary: `Thêm ${addedItems.length} gói dịch vụ mới vào dự án "${project.projectName}"`,
      reason: reason || null,
      details: {
        projectName: project.projectName,
        itemCount: addedItems.length,
        invoiceNumber: invoice.invoiceNumber,
        ...(consumedTicket
          ? {
              ticketId: consumedTicket._id,
              ticketNumber: consumedTicket.ticketNumber,
              ...(ticketOverride ? { ticketOverride } : {}),
            }
          : {}),
        changes: addedItems.map(
          (item) =>
            `${item.packageName}: ${item.duration} ${unitLabel(item.durationUnit)}, ` +
            `${formatVND(Number(item.sellingPrice || 0))}/đơn vị`
        ),
      },
    })
  })

  return respondWithProject(res, project._id)
})

// Bỏ dòng của lần gia hạn khỏi hóa đơn gia hạn đã xuất:
// - chưa thanh toán: sửa trực tiếp (xóa luôn hóa đơn nếu không còn dòng nào)
// - đã thanh toán: giữ nguyên hóa đơn, lập phiếu điều chỉnh giảm phần tiền của lần gia hạn
const removeRenewalFromInvoice = async ({
  invoiceId,
  item,
  renewal,
  project,
  reason,
  req,
  now,
  session,
}) => {
  const invoice = await lockInvoice(invoiceId, session, { projectId: project._id, sourceType: 'RENEWAL' })
  if (!invoice) throw Object.assign(new Error('Không tìm thấy hóa đơn gia hạn; không thể hoàn tác'), { status: StatusCodes.CONFLICT })
  if (invoice.paymentStatus === 'VOID') {
    throw Object.assign(
      new Error('Hóa đơn gia hạn đã hủy, không thể xóa lần gia hạn trước khi mở lại dự án'),
      { status: StatusCodes.CONFLICT }
    )
  }

  const last = await InvoiceAdjustment.findOne({ invoiceId: invoice._id })
    .sort({ issuedAt: -1, _id: -1 })
    .session(session)
    .lean()
  if (invoice.paymentStatus === 'PAID' || last) {
    const baseline = last ? { ...last.after, items: last.afterItems } : invoice
    const matches = baseline.items.map((line, i) => isRenewalInvoiceLine(line, item, renewal) ? i : -1).filter(i => i >= 0)
    if (matches.length > 1) throw Object.assign(new Error('Dòng hóa đơn gia hạn không xác định duy nhất; cần đối soát'), { status: StatusCodes.CONFLICT })
    const index = matches[0] ?? -1
    if (index < 0) throw Object.assign(new Error('Không tìm thấy dòng hóa đơn gia hạn; không thể hoàn tác'), { status: StatusCodes.CONFLICT })

    const remaining = baseline.items.filter((_, i) => i !== index)
    const adjustment = buildInvoiceAdjustment(baseline, {
      items: remaining,
      ...sumInvoiceLines(remaining),
    })
    if (!adjustment) return null

    const _id = new mongoose.Types.ObjectId()
    const adjustmentNumber = makeAdjustmentNumber(_id, now)
    await InvoiceAdjustment.insertMany(
      [
        {
          _id,
          adjustmentNumber,
          invoiceId: invoice._id,
          invoiceNumber: invoice.invoiceNumber,
          projectId: project._id,
          projectName: project.projectName,
          leadId: invoice.leadId ?? null,
          customerId: invoice.customerId,
          issuedAt: now,
          reason: reason.slice(0, 500),
          createdBy: req.user?._id ?? null,
          ...adjustment,
        },
      ],
      { session }
    )
    return { invoiceNumber: invoice.invoiceNumber, adjustmentNumber }
  }

  const matches = invoice.items.map((line, i) => isRenewalInvoiceLine(line, item, renewal) ? i : -1).filter(i => i >= 0)
  if (matches.length > 1) throw Object.assign(new Error('Dòng hóa đơn gia hạn không xác định duy nhất; cần đối soát'), { status: StatusCodes.CONFLICT })
  const index = matches[0] ?? -1
  if (index < 0) throw Object.assign(new Error('Không tìm thấy dòng hóa đơn gia hạn; không thể hoàn tác'), { status: StatusCodes.CONFLICT })

  const remaining = invoice.items.filter((_, i) => i !== index).map((line) => line.toObject())
  if (remaining.length === 0) {
    // Hủy vĩnh viễn hóa đơn rỗng thay vì xóa cứng để giữ tham chiếu lịch sử từ FinancialEvent.invoiceId
    invoice.items = []
    invoice.subtotal = 0
    invoice.discountAmount = 0
    invoice.vatAmount = 0
    invoice.total = 0
    invoice.paymentStatus = 'VOID'
    invoice.statusBeforeVoid = null
    invoice.voidedAt = now
    invoice.$locals.allowProjectCorrection = true
    await invoice.save({ session })
    return { invoiceNumber: invoice.invoiceNumber, voided: true }
  }

  invoice.items = remaining
  Object.assign(invoice, sumInvoiceLines(remaining))
  invoice.$locals.allowProjectCorrection = true
  await invoice.save({ session })
  return { invoiceNumber: invoice.invoiceNumber }
}

// DELETE /projects/:id/items/:itemId/renewals/:renewalId   body: { reason }
// Chỉ quản trị viên được xóa lần gia hạn gần nhất (sửa nhập nhầm) và bắt buộc nhập lý do.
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
  if (!renewal) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy lần gia hạn của gói')
  }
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
  if (!customer) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng của dự án')
  }

  const now = new Date()
  const updatedBy = req.user?.displayName || SYSTEM_ACTOR_NAME
  const itemId = String(item._id)
  const lineId = `${itemId}:renewal:${String(renewal._id)}`
  const activeEvents = await getActiveProjectEvents(project._id)
  const renewalEvent = activeEvents.find(
    (event) => event.eventType === 'RENEWAL' && event.lines?.some((line) => line.lineId === lineId)
  )

  // Trả hạn về trước lần gia hạn. Đã quá hạn từ trước và đã có CHURN của kỳ đó thì là EXPIRED,
  // còn lại để ACTIVE (job nhắc hạn sẽ tự chuyển EXPIRING_SOON / EXPIRED và ghi CHURN khi tới hạn).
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
    return fail(
      res,
      StatusCodes.FORBIDDEN,
      'Số liệu tháng trước đã khóa, chỉ quản trị viên được sửa.'
    )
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
    // Kỳ cũ đã hết hạn và đã ghi churn thì hủy luôn, còn lại chạy đến hạn rồi hủy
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

    // Gói đã hết hạn tiếp sau lần gia hạn này: CHURN của kỳ bị hủy cũng phải bỏ, nếu không sẽ tính churn hai lần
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

    if (!renewalEvent) throw Object.assign(new Error('Không tìm thấy sự kiện gia hạn; không thể hoàn tác'), { status: StatusCodes.CONFLICT })
    if (renewalEvent) {
      if (isPastMonth(renewalEvent.occurredAt, now)) {
        // Tháng gốc đã qua: ghi bút toán ADJUSTMENT bù trừ âm vào tháng hiện tại, giữ nguyên số liệu tháng đã khóa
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
          for (const field of moneyFields) {
            reversed[field] = -Number(line[field] || 0)
          }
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
        // Cùng tháng hiện tại: thay sự kiện gia hạn bằng ADJUSTMENT rỗng (không còn dòng doanh thu / chi phí)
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

      if (!renewalEvent.invoiceId) throw Object.assign(new Error('Lần gia hạn thiếu hóa đơn; không thể hoàn tác'), { status: StatusCodes.CONFLICT })
      if (renewalEvent.invoiceId) {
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
      }
    }
    if (transition?.to === 'CANCELLED') {
      await voidUncollectedInvoices({
        project,
        customerName: customer.fullName,
        now,
        session,
      })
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

// POST /projects/:id/items/:itemId/renew   body: { duration, reason? }
const renewServiceItem = asyncHandler(async (req, res) => {
  const found = await loadProjectAndItem(req, res)
  if (!found) return
  const { project, item } = found
  const customer = await Customer.findById(project.customerId)
  if (!customer) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng của dự án')
  }

  if (item.status === 'CANCELLED') {
    return fail(res, StatusCodes.BAD_REQUEST, 'Gói đã bị hủy, không thể gia hạn')
  }

  const duration = Number(req.body.duration)
  if (!isValidRenewDuration(duration)) {
    return fail(res, StatusCodes.BAD_REQUEST, RENEW_DURATION_ERROR)
  }

  return executeRenewals(req, res, { project, customer, entries: [{ item, duration }] })
})

// POST /projects/:id/items/renew   body: { items: [{ itemId, duration }], reason? }
const renewServiceItems = asyncHandler(async (req, res) => {
  const project = await Project.findOne({ _id: req.params.id, archivedAt: null })
  if (!project) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')

  const customer = await Customer.findById(project.customerId)
  if (!customer) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng của dự án')
  }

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

    if (!isValidRenewDuration(duration)) {
      return fail(res, StatusCodes.BAD_REQUEST, RENEW_DURATION_ERROR)
    }

    const item = project.serviceItems.id(itemId)
    if (!item) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy gói dịch vụ trong dự án')
    }
    if (item.status === 'CANCELLED') {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        `Gói "${item.packageName}" đã bị hủy, không thể gia hạn`
      )
    }
    entries.push({ item, duration })
  }

  return executeRenewals(req, res, { project, customer, entries })
})

// POST /projects/:id/items/:itemId/cancel   body: { reason? }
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
    // Gói đã hết hạn: xác nhận hủy ngay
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
  await mongoose.connection.transaction(async (session) => {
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
  return respondWithProject(res, project._id)
})

// POST /projects/:id/items/:itemId/undo-cancel   body: { reason? }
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
