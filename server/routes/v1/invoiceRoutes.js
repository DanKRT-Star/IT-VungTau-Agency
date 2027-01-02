import { Router } from 'express'
import {
  getInvoices,
  getInvoiceById,
  updatePaymentStatus,
  createSettlement,
  reverseSettlement,
} from '#controllers/invoiceController.js'
import { requirePermission } from '#middlewares/authMiddleware.js'

const router = Router()

// Hóa đơn chứa thông tin khách hàng và số tiền: dev không được xem
router.get('/', requirePermission('invoice.view'), getInvoices)
router.get('/:id', requirePermission('invoice.view'), getInvoiceById)
router.patch('/:id/payment-status', requirePermission('invoice.update_payment'), updatePaymentStatus)

// Thu thêm / hoàn chênh lệch của hóa đơn đã thanh toán (hoàn tiền và hủy: chỉ admin, kiểm tra ở controller)
router.post('/:id/settlements', requirePermission('invoice.update_payment'), createSettlement)
router.post('/:id/settlements/reverse', requirePermission('invoice.update_payment'), reverseSettlement)

export default router
