import { Router } from 'express'
import {
  getInvoices,
  getInvoiceById,
  updatePaymentStatus,
} from '#controllers/invoiceController.js'
import { requirePermission } from '#middlewares/authMiddleWare.js'

const router = Router()

// Hóa đơn chứa thông tin khách hàng và số tiền: dev không được xem
router.get('/', requirePermission('invoice.view'), getInvoices)
router.get('/:id', requirePermission('invoice.view'), getInvoiceById)
router.patch('/:id/payment-status', requirePermission('invoice.update_payment'), updatePaymentStatus)

export default router
