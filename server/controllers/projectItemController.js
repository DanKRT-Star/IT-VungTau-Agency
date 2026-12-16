import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Project from '#models/Project.js'
import Customer from '#models/Customer.js'
import Invoice from '#models/Invoice.js'
import { processExpirationReminders } from '#jobs/expirationReminderJob.js'
import { fail } from '#utils/response.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { buildBatchRenewalInvoiceData, makeInvoiceNumber } from '#utils/invoice.js'
import { recordLedgerEvents } from '#utils/ledger.js'
import { applyAutoStatus } from '#utils/projectAutoStatus.js'
import { formatDate, unitLabel } from '#utils/format.js'
import { SYSTEM_ACTOR_NAME } from '#utils/constants.js'
import {
  RENEW_DURATION_ERROR,
  applyRenewal,
  isValidRenewDuration,
  loadProjectAndItem,
  readReason,
  respondWithProject,
} from '#services/projectService.js'

// Gia hạn một hoặc nhiều gói trong cùng một lần: cập nhật gói, sinh sự kiện tài chính và hóa đơn gia hạn,
// lưu trong một transaction rồi ghi audit từng gói.
const executeRenewals = async (req, res, { project, customer, entries }) => {
  const now = new Date()
  const reason = readReason(req.body)
  const updatedBy = req.user?.displayName || SYSTEM_ACTOR_NAME
  const results = entries.map(({ item, duration }) =>
    applyRenewal(project, item, duration, now, reason, updatedBy)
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
        vatRate: result.item.vatRate,
        invoiceNumber: invoice.invoiceNumber,
      },
    })
  }

  return respondWithProject(res, project._id)
}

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
  const s = await processExpirationReminders()
  const parts = [
    `Đã gửi ${s.sent} email`,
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
  renewServiceItem,
  renewServiceItems,
  cancelServiceItem,
  undoCancelServiceItem,
  runReminderCheck,
}
