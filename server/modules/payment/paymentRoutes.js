import { Router } from 'express'
import { requirePermission } from '#middlewares/authMiddleware.js'
import {
  getPaymentStatus,
  getPaymentTransactions,
  resolvePaymentTransaction,
} from './paymentController.js'

const router = Router()

router.get('/status', requirePermission('invoice.view'), getPaymentStatus)
router.get('/transactions', requirePermission('invoice.view'), getPaymentTransactions)
router.patch('/transactions/:id/resolve', requirePermission('invoice.update_payment'), resolvePaymentTransaction)

export default router
