import { StatusCodes } from 'http-status-codes'
import Invoice from '#models/Invoice.js'
import { fail } from '#utils/response.js'
import { recordAuditLog } from '#utils/auditLogger.js'

const getInvoices = async (req, res, next) => {
  try {
    const invoices = await Invoice.find().sort({ issuedAt: -1, createdAt: -1 })
    return res.status(StatusCodes.OK).json({ success: true, data: invoices })
  } catch (error) {
    next(error)
  }
}

const getInvoiceById = async (req, res, next) => {
  try {
    const invoice = await Invoice.findById(req.params.id)
    if (!invoice) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
    return res.status(StatusCodes.OK).json({ success: true, data: invoice })
  } catch (error) {
    next(error)
  }
}

const updatePaymentStatus = async (req, res, next) => {
  try {
    const { paymentStatus } = req.body
    if (!['UNPAID', 'PAID'].includes(paymentStatus)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái thanh toán không hợp lệ')
    }

    const invoice = await Invoice.findById(req.params.id)
    if (!invoice) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')

    const previousStatus = invoice.paymentStatus
    invoice.paymentStatus = paymentStatus
    invoice.paidAt =
      paymentStatus === 'PAID' ? invoice.paidAt || new Date() : null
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

    return res.status(StatusCodes.OK).json({ success: true, data: invoice })
  } catch (error) {
    next(error)
  }
}

export { getInvoices, getInvoiceById, updatePaymentStatus }
