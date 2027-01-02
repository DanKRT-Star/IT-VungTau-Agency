import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import { asyncHandler } from '#utils/asyncHandler.js'
import { isAdminUser } from '#domain/financeRules.js'
import {
  buildPaginationMeta,
  getAsString,
  parsePagination,
} from '#utils/pagination.js'
import { hasPermission } from '#domain/permissions.js'
import { fail, ok, okPaged } from '#utils/response.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import PaymentTransaction from './PaymentTransaction.js'
import { getPaymentAvailability } from './paymentConfig.js'
import { handleSePayWebhook, verifySePayApiKey } from './paymentService.js'

const canManageAllPayments = (user) =>
  isAdminUser(user) ||
  (hasPermission(user, 'invoice.update_payment') && hasPermission(user, 'finance.view_all'))

export const sepayWebhook = asyncHandler(async (req, res) => {
  if (!verifySePayApiKey(req)) {
    return fail(res, StatusCodes.UNAUTHORIZED, 'Xác thực webhook SePay không hợp lệ.')
  }
  const result = await handleSePayWebhook(req.body ?? {})
  return ok(res, result)
})

export const getPaymentStatus = asyncHandler(async (req, res) => {
  const availability = await getPaymentAvailability()
  return ok(res, availability)
})

export const getPaymentTransactions = asyncHandler(async (req, res) => {
  if (!canManageAllPayments(req.user)) {
    return fail(
      res,
      StatusCodes.FORBIDDEN,
      'Chỉ quản trị viên hoặc người phụ trách tài chính toàn hệ thống mới xem được nhật ký giao dịch SePay.'
    )
  }

  const paging = parsePagination(req.query, { defaultPageSize: 20 })
  if (paging.error) return fail(res, StatusCodes.BAD_REQUEST, paging.error)

  const filter = {}
  const status = getAsString(req.query.status)
  if (status && status !== 'all') {
    if (!['MATCHED', 'MISMATCH', 'UNMATCHED', 'ALREADY_PAID'].includes(status)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái giao dịch không hợp lệ.')
    }
    filter.status = status
  }

  const monthKey = getAsString(req.query.monthKey)
  if (monthKey && /^\d{4}-\d{2}$/.test(monthKey)) {
    filter.vnMonthKey = monthKey
  }

  const listQuery = PaymentTransaction.find(filter)
    .select('-rawPayload')
    .populate('resolvedBy', 'displayName')
    .sort({ createdAt: -1, _id: -1 })
  if (!paging.all) listQuery.skip(paging.skip).limit(paging.pageSize)

  const [items, total] = await Promise.all([
    listQuery.lean(),
    PaymentTransaction.countDocuments(filter),
  ])

  return okPaged(res, items, buildPaginationMeta(paging, total))
})

export const resolvePaymentTransaction = asyncHandler(async (req, res) => {
  if (!canManageAllPayments(req.user)) {
    return fail(res, StatusCodes.FORBIDDEN, 'Bạn không có quyền đánh dấu đã đối soát giao dịch.')
  }
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy giao dịch.')
  }

  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : ''
  if (!note) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng nhập ghi chú đối soát.')
  }

  const tx = await PaymentTransaction.findById(req.params.id)
  if (!tx) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy giao dịch.')
  }
  if (tx.status === 'MATCHED') {
    return fail(res, StatusCodes.BAD_REQUEST, 'Giao dịch này đã tự khớp hóa đơn rồi.')
  }

  tx.resolvedBy = req.user._id
  tx.resolvedAt = new Date()
  tx.resolveNote = note
  await tx.save()

  await recordAuditLog({
    req,
    action: 'PAYMENT_TX_RESOLVE',
    targetType: 'PaymentTransaction',
    targetId: tx._id,
    targetName: tx.providerTxId,
    summary: `Đánh dấu đã đối soát giao dịch SePay ${tx.providerTxId}`,
    reason: note,
    details: { status: tx.status, transferAmount: tx.transferAmount },
  })

  return ok(res, {
    _id: tx._id,
    resolvedAt: tx.resolvedAt,
    resolveNote: tx.resolveNote,
    resolvedBy: { _id: req.user._id, displayName: req.user.displayName },
  })
})
