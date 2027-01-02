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
import {
  grantCustomerPortalAccount,
  resetCustomerPortalPassword,
  updateCustomerPortalAccountStatus,
} from '#modules/portal/customerAccountController.js'
import { requirePermission } from '#middlewares/authMiddleware.js'

const router = Router()

// Hồ sơ khách hàng chứa CCCD / mã số thuế: dev không được truy cập.
// PM / kinh doanh chỉ thấy khách hàng mình phụ trách (lọc trong controller), admin thấy tất cả.
router.post('/', requirePermission('customer.manage'), createCustomer)
router.post('/bulk-delete', requirePermission('customer.delete'), bulkDeleteCustomers)
router.get('/', requirePermission('customer.view'), getCustomers)
// Đặt trước '/:id' để 'support-staff' không bị hiểu là một id
router.get('/support-staff', requirePermission('customer.view'), getSupportStaffOptions)
router.get('/:id', requirePermission('customer.view'), getCustomerById)
router.put('/:id', requirePermission('customer.manage'), updateCustomer)
router.delete('/:id', requirePermission('customer.delete'), deleteCustomer)

// Tài khoản cổng khách hàng (mặc định chỉ admin có quyền customer.account_manage)
router.post('/:id/portal-account', requirePermission('customer.account_manage'), grantCustomerPortalAccount)
router.patch('/:id/portal-account', requirePermission('customer.account_manage'), updateCustomerPortalAccountStatus)
router.post(
  '/:id/portal-account/password',
  requirePermission('customer.account_manage'),
  resetCustomerPortalPassword
)

export default router