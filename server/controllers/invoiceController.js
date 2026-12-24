import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Invoice from '#models/Invoice.js'
import InvoiceAdjustment from '#models/InvoiceAdjustment.js'
import InvoiceSettlement from '#models/InvoiceSettlement.js'
import Project from '#models/Project.js'
import { applyAutoStatus } from '#utils/projectAutoStatus.js'
import { PROJECT_STATUS_LABELS, SYSTEM_ACTOR_NAME } from '#utils/constants.js'
import { loadInvoiceBalances } from '#services/invoiceBalanceService.js'
import { findReversibleSettlement } from '#utils/invoiceBalance.js'
import { fail, ok, okPaged } from '#utils/response.js'
import { lockInvoice } from '#utils/invoiceLock.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import {
  buildPaginationMeta,
  buildSearchRegex,
  getAsString,
  parsePagination,
  readSearchQuery,
} from '#utils/pagination.js'
import { hasPermission } from '#utils/permissions.js'
import { isAdminUser } from '#utils/financeRules.js'

// Người có project.view_all thấy mọi hóa đơn; người khác chỉ thấy hóa đơn do mình phụ trách lúc xuất (leadId snapshot trên hóa đơn,
// không phụ thuộc dự án còn tồn tại hay không)
const getInvoiceScope = async (user) => (hasPermission(user, 'project.view_all') ? {} : { leadId: user._id })

const getInvoices = asyncHandler(async (req, res) => {
  const paging = parsePagination(req.query, { defaultPageSize: 20 })
  if (paging.error) return fail(res, StatusCodes.BAD_REQUEST, paging.error)

  const search = readSearchQuery(req.query.q)
  if (search.error) return fail(res, StatusCodes.BAD_REQUEST, search.error)

  const scope = await getInvoiceScope(req.user)
  const filter = { ...scope }

  const paymentStatus = getAsString(req.query.paymentStatus)
  if (paymentStatus && paymentStatus !== 'all') {
    if (!['DRAFT', 'UNPAID', 'PAID', 'VOID'].includes(paymentStatus)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái thanh toán không hợp lệ')
    }
    filter.paymentStatus = paymentStatus
  }

  const regex = buildSearchRegex(search.value)
  if (regex) {
    filter.$or = [{ invoiceNumber: regex }, { customerName: regex }, { projectName: regex }]
  }

  const listQuery = Invoice.find(filter).sort({ issuedAt: -1, createdAt: -1, _id: -1 })
  if (!paging.all) listQuery.skip(paging.skip).limit(paging.pageSize)

  const [invoices, total] = await Promise.all([
    listQuery.lean(),
    Invoice.countDocuments(filter),
  ])

  const balances = await loadInvoiceBalances(invoices)
  const items = invoices.map((invoice) => ({
    ...invoice,
    balance: balances.get(String(invoice._id)) ?? 0,
  }))
  return okPaged(res, items, buildPaginationMeta(paging, total))
})

const getInvoiceById = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
  }
  const scope = await getInvoiceScope(req.user)
  const invoice = await Invoice.findOne({ _id: req.params.id, ...scope })
  if (!invoice) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
  // Phiếu điều chỉnh (nếu dự án bị sửa sau khi hóa đơn đã thanh toán)
  const adjustments = await InvoiceAdjustment.find({ invoiceId: invoice._id })
    .sort({ issuedAt: 1, _id: 1 })
    .lean()
  const settlements = await InvoiceSettlement.find({ invoiceId: invoice._id })
    .sort({ createdAt: 1, _id: 1 })
    .populate('createdBy', 'displayName')
    .lean()
  const balances = await loadInvoiceBalances([invoice])
  return ok(res, {
    ...invoice.toObject(),
    adjustments,
    settlements,
    balance: balances.get(String(invoice._id)) ?? 0,
  })
})

const getUnpayError = async (user, reason) => {
  if (!isAdminUser(user)) {
    return { status: StatusCodes.FORBIDDEN, message: 'Chỉ quản trị viên được bỏ xác nhận thanh toán' }
  }
  return reason ? null : { status: StatusCodes.BAD_REQUEST, message: 'Vui lòng nhập lý do' }
}

class SettlementError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

// Khóa hóa đơn trong transaction rồi mới đọc số dư: hai người bấm cùng lúc thì người sau chạy lại
// trên số dư mới (MongoDB write conflict) nên không thu / hoàn hai lần.
const withLockedInvoice = async (req, res, work) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
  }
  const scope = await getInvoiceScope(req.user)
  const found = await Invoice.findOne({ _id: req.params.id, ...scope }).select('_id').lean()
  if (!found) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')

  try {
    let result
    await mongoose.connection.transaction(async (session) => {
      const locked = await lockInvoice(found._id, session, scope)
      if (!locked) throw new SettlementError(StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
      const invoice = locked.toObject()
      result = await work(invoice, session)
    })
    return ok(res, result)
  } catch (error) {
    if (error instanceof SettlementError) return fail(res, error.status, error.message)
    throw error
  }
}

const saveSettlement = async (req, session, invoice, data, action, summary) => {
  const [settlement] = await InvoiceSettlement.create(
    [
      {
        invoiceId: invoice._id,
        invoiceNumber: invoice.invoiceNumber,
        customerId: invoice.customerId,
        createdBy: req.user?._id ?? null,
        ...data,
      },
    ],
    { session }
  )
  await recordAuditLog({
    req,
    session,
    action,
    targetType: 'Invoice',
    targetId: invoice._id,
    targetName: invoice.invoiceNumber,
    summary,
    reason: data.note || null,
    details: { amount: data.amount },
  })
  return settlement.toObject()
}

const readNote = (value) => (typeof value === 'string' ? value.trim().slice(0, 500) : '')

// POST /invoices/:id/settlements   body: { expectedAmount, note? }
// Ghi nhận đã thu thêm (số dư dương) hoặc đã hoàn tiền (số dư âm, chỉ admin) đúng bằng số dư hiện tại
const createSettlement = asyncHandler(async (req, res) => {
  const expected = Number(req.body?.expectedAmount)
  return withLockedInvoice(req, res, async (invoice, session) => {
    const balance = (await loadInvoiceBalances([invoice], session)).get(String(invoice._id)) ?? 0
    if (!balance) {
      throw new SettlementError(StatusCodes.CONFLICT, 'Hóa đơn không còn khoản phải thu hay phải hoàn')
    }
    if (expected !== balance) {
      throw new SettlementError(StatusCodes.CONFLICT, 'Số dư vừa thay đổi, vui lòng tải lại')
    }
    if (balance < 0 && !isAdminUser(req.user)) {
      throw new SettlementError(StatusCodes.FORBIDDEN, 'Chỉ quản trị viên được xác nhận đã hoàn tiền')
    }
    return saveSettlement(
      req,
      session,
      invoice,
      { amount: balance, note: readNote(req.body?.note) },
      'INVOICE_SETTLEMENT',
      `${balance > 0 ? 'Thu thêm' : 'Hoàn tiền'} hóa đơn ${invoice.invoiceNumber}`
    )
  })
})

// POST /invoices/:id/settlements/reverse   body: { reason }   (admin, khi ghi nhầm)
const reverseSettlement = asyncHandler(async (req, res) => {
  if (!isAdminUser(req.user)) {
    return fail(res, StatusCodes.FORBIDDEN, 'Chỉ quản trị viên được hủy lần thu / hoàn tiền')
  }
  const reason = readNote(req.body?.reason)
  if (!reason) return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng nhập lý do')
  return withLockedInvoice(req, res, async (invoice, session) => {
    const settlements = await InvoiceSettlement.find({ invoiceId: invoice._id }).session(session).lean()
    const target = findReversibleSettlement(settlements)
    if (!target) {
      throw new SettlementError(StatusCodes.CONFLICT, 'Không có lần thu / hoàn nào để hủy')
    }
    return saveSettlement(
      req,
      session,
      invoice,
      { amount: -target.amount, note: reason, reversalOf: target._id },
      'INVOICE_SETTLEMENT_REVERSE',
      `Hủy lần thu / hoàn tiền của hóa đơn ${invoice.invoiceNumber}`
    )
  })
})

// PATCH /invoices/adjustments/:id/payment-status   (phần khách phải trả thêm trên phiếu DC)
const updateAdjustmentPayment = asyncHandler(async (req, res) => {
  const { paymentStatus } = req.body || {}
  if (!mongoose.isValidObjectId(req.params.id) || !['UNPAID', 'PAID'].includes(paymentStatus)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Yêu cầu không hợp lệ')
  }
  const scope = await getInvoiceScope(req.user)
  const adjustment = await InvoiceAdjustment.findOne({ _id: req.params.id, ...scope }).lean()
  if (!adjustment) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy phiếu điều chỉnh')
  if (!(adjustment.delta.total > 0)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Phiếu này không có khoản phải thu thêm')
  }
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim().slice(0, 500) : ''
  if (adjustment.paymentStatus === 'PAID' && paymentStatus === 'UNPAID') {
    const error = await getUnpayError(req.user, reason)
    if (error) return fail(res, error.status, error.message)
  }
  const paidAt = paymentStatus === 'PAID' ? adjustment.paidAt || new Date() : null
  await mongoose.connection.transaction(async (session) => {
    await InvoiceAdjustment.updateOne(
      { _id: adjustment._id },
      { $set: { paymentStatus, paidAt } },
      { session }
    )
    await recordAuditLog({
      req,
      session,
      action: 'ADJUSTMENT_PAYMENT_STATUS_UPDATE',
      targetType: 'InvoiceAdjustment',
      targetId: adjustment._id,
      targetName: adjustment.adjustmentNumber,
      summary: `Cập nhật thanh toán phiếu ${adjustment.adjustmentNumber}`,
      reason: reason || null,
      details: { before: adjustment.paymentStatus || 'UNPAID', after: paymentStatus },
    })
  })
  return ok(res, { ...adjustment, paymentStatus, paidAt })
})

// Thu đủ các hóa đơn nháp thì dự án nháp chuyển sang đang hoạt động
const activateDraftProject = async (invoice, user, session) => {
  const project = await Project.findOne({ _id: invoice.projectId, status: 'DRAFT', archivedAt: null }).session(session)
  if (!project) return
  const waiting = await Invoice.exists({
    projectId: project._id,
    paymentStatus: 'DRAFT',
    total: { $gt: 0 },
  }).session(session)
  if (waiting) return

  const now = new Date()
  const reason = `Đã thu tiền hóa đơn ${invoice.invoiceNumber}`
  project.status = 'ACTIVE'
  project.statusHistory.push({
    from: 'DRAFT',
    to: 'ACTIVE',
    at: now,
    by: user._id,
    byName: user.displayName || '',
    reason,
  })
  project.history.push({
    updatedBy: user.displayName || SYSTEM_ACTOR_NAME,
    summary: 'Đổi trạng thái dự án',
    changes: [{ detail: `Trạng thái: ${PROJECT_STATUS_LABELS.DRAFT} → ${PROJECT_STATUS_LABELS.ACTIVE}`, reason }],
  })
  applyAutoStatus(project, now) // gói đã hết hạn trong lúc chờ thu thì tạm dừng
  await project.save({ session })
}

const updatePaymentStatus = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
  }
  const { paymentStatus } = req.body || {}
  if (!['UNPAID', 'PAID'].includes(paymentStatus)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái thanh toán không hợp lệ')
  }

  const scope = await getInvoiceScope(req.user)
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : ''
  let invoice
  try {
    await mongoose.connection.transaction(async (session) => {
      invoice = await lockInvoice(req.params.id, session, scope)
      if (!invoice) throw new SettlementError(StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
      const previousStatus = invoice.paymentStatus
      if (previousStatus === paymentStatus) return
      if (previousStatus === 'VOID') {
        throw new SettlementError(StatusCodes.CONFLICT, 'Hóa đơn đã hủy, hãy mở lại dự án nếu cần thu tiền')
      }
      if (previousStatus === 'DRAFT' && paymentStatus !== 'PAID') {
        throw new SettlementError(StatusCodes.BAD_REQUEST, 'Hóa đơn nháp chỉ có thể xác nhận đã thu tiền')
      }
      if (previousStatus === 'PAID' && paymentStatus === 'UNPAID') {
        const error = await getUnpayError(req.user, reason)
        if (error) throw new SettlementError(error.status, error.message)
        if (await Project.exists({ _id: invoice.projectId, status: 'CANCELLED' }).session(session)) {
          throw new SettlementError(StatusCodes.CONFLICT, 'Dự án đã hủy, hãy mở lại dự án trước')
        }
        if (await InvoiceAdjustment.exists({ invoiceId: invoice._id }).session(session)) {
          throw new SettlementError(StatusCodes.CONFLICT, 'Hóa đơn đã có phiếu điều chỉnh, không thể chuyển về chưa thanh toán')
        }
      }
      invoice.paymentStatus = paymentStatus
      invoice.paidAt = paymentStatus === 'PAID' ? new Date() : null
      await invoice.save({ session })
      if (paymentStatus === 'PAID' && invoice.sourceType === 'SALE') {
        await activateDraftProject(invoice, req.user, session)
      }
      await recordAuditLog({ req, session, action: 'INVOICE_PAYMENT_STATUS_UPDATE',
        targetType: 'Invoice', targetId: invoice._id, targetName: invoice.invoiceNumber,
        summary: `Cập nhật thanh toán hóa đơn ${invoice.invoiceNumber}`, reason: reason || null,
        details: { before: previousStatus, after: paymentStatus } })
    })
  } catch (error) {
    if (error instanceof SettlementError) return fail(res, error.status, error.message)
    throw error
  }

  return ok(res, invoice)
})

export { getInvoices, getInvoiceById, updatePaymentStatus, createSettlement, reverseSettlement }
