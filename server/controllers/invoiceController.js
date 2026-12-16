import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Invoice from '#models/Invoice.js'
import { fail, ok } from '#utils/response.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { asyncHandler } from '#utils/asyncHandler.js'

// Admin thấy mọi hóa đơn; PM chỉ thấy hóa đơn do mình phụ trách lúc xuất (leadId snapshot trên hóa đơn,
// không phụ thuộc dự án còn tồn tại hay không)
const getInvoiceScope = async (user) => (user.role === 'admin' ? {} : { leadId: user._id })

const getInvoices = asyncHandler(async (req, res) => {
  const scope = await getInvoiceScope(req.user)
  const invoices = await Invoice.find(scope).sort({ issuedAt: -1, createdAt: -1 })
  return ok(res, invoices)
})

const getInvoiceById = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
  }
  const scope = await getInvoiceScope(req.user)
  const invoice = await Invoice.findOne({ _id: req.params.id, ...scope })
  if (!invoice) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
  return ok(res, invoice)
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