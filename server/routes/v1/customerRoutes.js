import { Router } from 'express'
import {
  createCustomer,
  getCustomers,
  getSupportStaffOptions,
  getCustomerById,
  updateCustomer,
  deleteCustomer,
  bulkDeleteCustomers,
} from '#controllers/customerController.js'
import { authorizeRole } from '#middlewares/authMiddleWare.js'

const router = Router()

// Hồ sơ khách hàng chứa CCCD / mã số thuế: dev không được truy cập.
// PM / kinh doanh chỉ thấy khách hàng mình phụ trách (lọc trong controller), admin thấy tất cả.
router.post('/', authorizeRole('admin', 'pm', 'sales'), createCustomer)
router.post('/bulk-delete', authorizeRole('admin'), bulkDeleteCustomers)
router.get('/', authorizeRole('admin', 'pm', 'sales'), getCustomers)
// Đặt trước '/:id' để 'support-staff' không bị hiểu là một id
router.get('/support-staff', authorizeRole('admin', 'pm', 'sales'), getSupportStaffOptions)
router.get('/:id', authorizeRole('admin', 'pm', 'sales'), getCustomerById)
router.put('/:id', authorizeRole('admin', 'pm', 'sales'), updateCustomer)
router.delete('/:id', authorizeRole('admin'), deleteCustomer)

export default router