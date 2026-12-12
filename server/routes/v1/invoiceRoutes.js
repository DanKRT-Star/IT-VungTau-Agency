import { Router } from 'express'
import {
  getInvoices,
  getInvoiceById,
  updatePaymentStatus,
} from '#controllers/invoiceController.js'
import { authorizeRole } from '#middlewares/authMiddleWare.js'

const router = Router()

// Hóa đơn chứa thông tin khách hàng và số tiền: dev không được xem
router.get('/', authorizeRole('admin', 'pm'), getInvoices)
router.get('/:id', authorizeRole('admin', 'pm'), getInvoiceById)
router.patch('/:id/payment-status', authorizeRole('admin', 'pm'), updatePaymentStatus)

export default router
