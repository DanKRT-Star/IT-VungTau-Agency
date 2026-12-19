import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Invoice from '#models/Invoice.js'
import InvoiceAdjustment from '#models/InvoiceAdjustment.js'
import { fail, ok } from '#utils/response.js'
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
    if (!['UNPAID', 'PAID'].includes(paymentStatus)) {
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

  return res.status(StatusCodes.OK).json({
    success: true,
    data: invoices,
    pagination: buildPaginationMeta(paging, total),
  })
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
  return ok(res, { ...invoice.toObject(), adjustments })
})

const updatePaymentStatus = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
  }
  const { paymentStatus } = req.body || {}
  if (!['UNPAID', 'PAID'].includes(paymentStatus)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái thanh toán không hợp lệ')
  }

  const scope = await getInvoiceScope(req.user)
  const invoice = await Invoice.findOne({ _id: req.params.id, ...scope })
  if (!invoice) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')

  const previousStatus = invoice.paymentStatus
  invoice.paymentStatus = paymentStatus
  invoice.paidAt = paymentStatus === 'PAID' ? invoice.paidAt || new Date() : null
  await invoice.save()

  if (previousStatus !== paymentStatus) {
    await recordAuditLog({
      req,
      action: 'INVOICE_PAYMENT_STATUS_UPDATE',
      targetType: 'Invoice',
      targetId: invoice._id,
      targetName: invoice.invoiceNumber,
      summary: `Cập nhật thanh toán hóa đơn ${invoice.invoiceNumber}`,
      details: { before: previousStatus, after: paymentStatus },
    })
  }

  return ok(res, invoice)
})

export { getInvoices, getInvoiceById, updatePaymentStatus }