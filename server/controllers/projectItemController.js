import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Project from '#models/Project.js'
import Customer from '#models/Customer.js'
import Invoice from '#models/Invoice.js'
import InvoiceAdjustment from '#models/InvoiceAdjustment.js'
import FinancialEvent from '#models/FinancialEvent.js'
import { runExpirationRemindersExclusive } from '#jobs/expirationReminderJob.js'
import { fail } from '#utils/response.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import {
  buildAddedItemsInvoiceData,
  buildBatchRenewalInvoiceData,
  buildInvoiceAdjustment,
  isRenewalInvoiceLine,
  makeAdjustmentNumber,
  makeInvoiceNumber,
  sumInvoiceLines,
} from '#utils/invoice.js'
import { addVat, createServiceSaleEvent, serviceCycleAmounts } from '#utils/financials.js'
import {
  buildSupersededEventCopies,
  findChurnEventsOfPeriod,
  getActiveProjectEvents,
  recordLedgerEvents,
} from '#utils/ledger.js'
import { applyAutoStatus } from '#utils/projectAutoStatus.js'
import { calculateEndDate } from '#utils/serviceDates.js'
import { formatDate, formatVND, unitLabel } from '#utils/format.js'
import { DURATION_UNITS, SYSTEM_ACTOR_NAME } from '#utils/constants.js'
import {
  RENEW_DURATION_ERROR,
  SERVICE_ITEM_FIELDS,
  DUPLICATE_RENEWAL_ERROR,
  applyRenewal,
  isDuplicateRenewal,
  isValidRenewDuration,
  loadProjectAndItem,
  pick,
  readReason,
  resolveRenewalPricing,
  respondWithProject,
  validateServiceAndVendorRefs,
} from '#services/projectService.js'

// Gia hạn một hoặc nhiều gói trong cùng một lần: cập nhật gói, sinh sự kiện tài chính và hóa đơn gia hạn,
// lưu trong một transaction rồi ghi audit từng gói.
const executeRenewals = async (req, res, { project, customer, entries }) => {
  const now = new Date()
  if (entries.some(({ item, duration }) => isDuplicateRenewal(item, duration, now))) {
    return fail(res, StatusCodes.CONFLICT, DUPLICATE_RENEWAL_ERROR)
  }
  const reason = readReason(req.body)
  const updatedBy = req.user?.displayName || SYSTEM_ACTOR_NAME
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
  await mongoose.connection.transaction(async (session) => {
    await project.save({ session })
    await invoice.save({ session })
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
  })

  for (const result of results) {
    await recordAuditLog({
      req,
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
      },
    })
  }

  return respondWithProject(res, project._id)
}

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
  const normalizedItems = []
  for (const rawItem of rawItems) {
    const item = pick(rawItem, SERVICE_ITEM_FIELDS)
    const packageName = typeof item.packageName === 'string' ? item.packageName.trim() : ''
    const duration = Number(item.duration)
    const costPrice = Number(item.costPrice ?? 0)
    const sellingPrice = Number(item.sellingPrice ?? 0)
    const vatRate = Number(item.vatRate ?? 0)
    const start = item.startDate ? new Date(item.startDate) : now

    if (
      !packageName ||
      !mongoose.isValidObjectId(item.serviceId) ||
      !mongoose.isValidObjectId(item.vendorId) ||
      !Number.isInteger(duration) ||
      duration < 1 ||
      !DURATION_UNITS.includes(item.durationUnit) ||
      !Number.isFinite(costPrice) ||
      costPrice < 0 ||
      !Number.isFinite(sellingPrice) ||
      sellingPrice < 0 ||
      !Number.isFinite(vatRate) ||
      vatRate < 0 ||
      Number.isNaN(start.getTime())
    ) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Thông tin gói dịch vụ thêm mới không hợp lệ')
    }

    normalizedItems.push({
      ...item,
      isInitial: false,
      packageName,
      duration,
      costPrice,
      sellingPrice,
      vatRate,
      startDate: start,
      endDate: calculateEndDate(start, duration, item.durationUnit),
      status: 'ACTIVE',
      reminder30SentAt: null,
    })
  }

  const refError = await validateServiceAndVendorRefs(normalizedItems)
  if (refError) {
    return fail(res, StatusCodes.BAD_REQUEST, refError)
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
  const saleEvents = addedItems.map((item) => {
    const event = createServiceSaleEvent(item, project.customerId, now)
    event.invoiceId = invoice._id
    return event
  })

  await mongoose.connection.transaction(async (session) => {
    await project.save({ session })
    await invoice.save({ session })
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
  })

  await recordAuditLog({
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
      changes: addedItems.map(
        (item) =>
          `${item.packageName}: ${item.duration} ${unitLabel(item.durationUnit)}, ` +
          `${formatVND(Number(item.sellingPrice || 0))}/đơn vị`
      ),
    },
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
  const invoice = await Invoice.findById(invoiceId).session(session)
  if (!invoice) return null

  if (invoice.paymentStatus === 'PAID') {
    const last = await InvoiceAdjustment.findOne({ invoiceId: invoice._id })
      .sort({ issuedAt: -1, _id: -1 })
      .session(session)
      .lean()
    const baseline = last ? { ...last.after, items: last.afterItems } : invoice
    const index = baseline.items.findIndex((line) => isRenewalInvoiceLine(line, item, renewal))
    if (index < 0) return null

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

  const index = invoice.items.findIndex((line) => isRenewalInvoiceLine(line, item, renewal))
  if (index < 0) return null

  const remaining = invoice.items.filter((_, i) => i !== index).map((line) => line.toObject())
  if (remaining.length === 0) {
    await Invoice.deleteOne({ _id: invoice._id }, { session })
    return { invoiceNumber: invoice.invoiceNumber, deleted: true }
  }

  invoice.items = remaining
  Object.assign(invoice, sumInvoiceLines(remaining))
  invoice.$locals.allowProjectCorrection = true
  await invoice.save({ session })
  return { invoiceNumber: invoice.invoiceNumber }
}

// DELETE /projects/:id/items/:itemId/renewals/:renewalId   body: { reason? }
// Hoàn tác MỘT lần gia hạn (chỉ lần gần nhất): trả hạn gói về trước lần gia hạn, hủy sự kiện doanh thu của lần
// gia hạn trong sổ cái và gỡ dòng tương ứng khỏi hóa đơn gia hạn. Giá lúc mua của gói không bị đụng tới.
const removeItemRenewal = asyncHandler(async (req, res) => {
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
  const reason = readReason(req.body)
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
  // CHURN ghi vào cuối kỳ do lần gia hạn này tạo ra (gói hết hạn lần nữa sau khi gia hạn) không còn ý nghĩa
  // khi kỳ đó bị hủy: phải thay thế nó, nếu không gói bị tính churn hai lần (một ở hạn cũ, một ở hạn mới).
  // Churn ở hạn cũ (previousEnd) giữ nguyên: nó trở lại thành churn "chưa được gia hạn bù".
  const staleChurnEvents = findChurnEventsOfPeriod(activeEvents, itemId, [
    newEnd,
    renewal.newEndDate,
  ])
  const addedTotal = Math.round(addVat(serviceCycleAmounts(renewal).revenue, renewal.vatRate))
  const packageName = item.packageName
  const duration = renewal.duration
  const unit = item.durationUnit

  const removedRenewal = renewal.toObject()
  item.renewals.pull(renewal._id)
  item.endDate = previousEnd
  item.status = previousEnd <= now && churnRecorded ? 'EXPIRED' : 'ACTIVE'
  item.reminders = []
  item.reminder30SentAt = null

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
  applyAutoStatus(project, now)

  let invoiceResult = null
  await mongoose.connection.transaction(async (session) => {
    await project.save({ session })

    if (renewalEvent) {
      // Sổ cái bất biến: thay sự kiện gia hạn bằng một ADJUSTMENT rỗng (không còn dòng doanh thu / chi phí)
      const [copy] = buildSupersededEventCopies(
        [renewalEvent],
        {
          projectId: project._id,
          projectName: project.projectName,
          leadId: project.leadId,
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

      if (renewalEvent.invoiceId) {
        invoiceResult = await removeRenewalFromInvoice({
          invoiceId: renewalEvent.invoiceId,
          item: { packageName },
          renewal: removedRenewal,
          project,
          reason,
          req,
          now,
          session,
        })
      }
    }

    if (staleChurnEvents.length > 0) {
      // Cùng cách với sự kiện gia hạn: ADJUSTMENT rỗng trỏ supersedes về CHURN gốc (sổ cái vẫn chỉ thêm)
      const churnCopies = buildSupersededEventCopies(
        staleChurnEvents,
        {
          projectId: project._id,
          projectName: project.projectName,
          leadId: project.leadId,
          customerId: project.customerId,
          customerName: customer.fullName,
        },
        new Map(staleChurnEvents.map((event) => [String(event._id), { lines: [] }]))
      )
      await FinancialEvent.insertMany(
        churnCopies.map((copy) => ({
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
  })

  await recordAuditLog({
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
      voidedChurnEvents: staleChurnEvents.length,
      sellingPrice: removedRenewal.sellingPrice,
      ...(invoiceResult ? { invoice: invoiceResult } : {}),
    },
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

  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : ''
  item.cancelRequestedAt = new Date()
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

  applyAutoStatus(project)
  await project.save()
  await recordAuditLog({
    req,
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
    },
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

  item.cancelAtEnd = false
  item.cancelRequestedAt = null
  item.cancelReason = ''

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

  await project.save()
  await recordAuditLog({
    req,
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
    },
  })
  return respondWithProject(res, project._id)
})

const runReminderCheck = asyncHandler(async (req, res) => {
  const outcome = await runExpirationRemindersExclusive()
  if (outcome.locked) {
    return fail(
      res,
      StatusCodes.CONFLICT,
      'Một lượt quét nhắc hạn khác đang chạy, vui lòng thử lại sau ít phút'
    )
  }
  const s = outcome.result
  const parts = [
    `Đã gửi ${s.sent} email (nhắc ${s.sentItems} gói)`,
    s.failed && `${s.failed} gói gửi lỗi`,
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
    s.conflicts && `${s.conflicts} dự án bị bỏ qua vì vừa được người khác thay đổi (sẽ xử lý ở lượt sau)`,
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