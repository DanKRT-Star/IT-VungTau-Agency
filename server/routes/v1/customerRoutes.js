import { Router } from 'express'
import {
  createCustomer,
  getCustomers,
  getCustomerById,
  updateCustomer,
  deleteCustomer,
  bulkDeleteCustomers,
} from '#controllers/customerController.js'
import { authorizeRole } from '#middlewares/authMiddleWare.js'

const router = Router()

// Hồ sơ khách hàng chứa CCCD / mã số thuế: dev không được truy cập
router.post('/', authorizeRole('admin', 'pm'), createCustomer)
router.post('/bulk-delete', authorizeRole('admin'), bulkDeleteCustomers)
router.get('/', authorizeRole('admin', 'pm'), getCustomers)
router.get('/:id', authorizeRole('admin', 'pm'), getCustomerById)
router.put('/:id', authorizeRole('admin', 'pm'), updateCustomer)
router.delete('/:id', authorizeRole('admin'), deleteCustomer)

export default router
