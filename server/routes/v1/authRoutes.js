import { Router } from 'express'
import {
  signIn,
  signOut,
  refreshToken,
  verifyOtp,
  resendOtp,
  createStaffAccount,
  deactivateStaffAccount,
  getStaffAccounts,
  updateStaffAccount,
  resetStaffPassword,
} from '#controllers/authController.js'
import { getMe, changePassword, updateTwoFactor } from '#controllers/profileController.js'
import { getPermissionCatalogHandler } from '#controllers/permissionController.js'
import { protectedRoute, requirePermission } from '#middlewares/authMiddleware.js'
import {
  signInLimiter,
  refreshLimiter,
  otpVerifyLimiter,
  otpResendLimiter,
  apiLimiter,
  heavyLimiter,
  passwordCheckLimiter,
} from '#middlewares/rateLimiter.js'
import {
  getStaffPresence,
  recordPresenceHeartbeat,
} from '#controllers/staffPresenceController.js'
import {
  closeKpiMonth,
  exportAllKpi,
  exportMyKpi,
  exportStaffKpi,
  getKpiConfig,
  getMyKpi,
  getStaffKpi,
  updateKpiConfig,
} from '#controllers/staffKpiController.js'

const router = Router()

// Công khai
router.post('/signin', signInLimiter, signIn)
router.post('/verify-otp', otpVerifyLimiter, verifyOtp)
router.post('/resend-otp', otpResendLimiter, resendOtp)
router.post('/signout', signOut)
router.post('/refresh', refreshLimiter, refreshToken)

// Người dùng đã đăng nhập
router.get('/me', protectedRoute, apiLimiter, getMe)
router.patch('/me/two-factor', protectedRoute, apiLimiter, passwordCheckLimiter, updateTwoFactor)
router.post('/change-password', protectedRoute, apiLimiter, passwordCheckLimiter, changePassword)
router.post('/presence', protectedRoute, apiLimiter, requirePermission('presence.track'), recordPresenceHeartbeat)
// PM / dev xem và xuất KPI của chính mình
router.get('/me/kpi', protectedRoute, apiLimiter, requirePermission('kpi.view_own'), getMyKpi)
router.get('/me/kpi/export', protectedRoute, heavyLimiter, requirePermission('kpi.view_own'), exportMyKpi)

// Danh mục quyền + mẫu role (frontend dùng để vẽ checkbox và tick sẵn khi chọn role)
router.get('/permissions', protectedRoute, apiLimiter, requirePermission('staff.manage'), getPermissionCatalogHandler)
// Quản lý tài khoản nội bộ cần quyền staff.manage
router.post('/users', protectedRoute, apiLimiter, requirePermission('staff.manage'), createStaffAccount)
// PM / kinh doanh cần xem danh sách nhân sự để chọn người phụ trách khách hàng
router.get('/users', protectedRoute, apiLimiter, requirePermission('staff.view'), getStaffAccounts)
// Cấu hình trọng số & ngưỡng KPI theo module quyền (chỉ admin được sửa)
router.get('/kpi-config', protectedRoute, apiLimiter, requirePermission('kpi.view_all'), getKpiConfig)
router.put('/kpi-config', protectedRoute, apiLimiter, requirePermission('kpi.view_all'), updateKpiConfig)
// Đặt trước các route có :id để 'kpi' không bị hiểu là một id
router.get('/users/kpi/export', protectedRoute, heavyLimiter, requirePermission('kpi.view_all'), exportAllKpi)
router.post('/users/kpi/close', protectedRoute, heavyLimiter, requirePermission('kpi.view_all'), closeKpiMonth)
router.get('/users/:id/presence', protectedRoute, apiLimiter, requirePermission('presence.view_all'), getStaffPresence)
router.get('/users/:id/kpi', protectedRoute, apiLimiter, requirePermission('kpi.view_all'), getStaffKpi)
router.get('/users/:id/kpi/export', protectedRoute, heavyLimiter, requirePermission('kpi.view_all'), exportStaffKpi)
router.patch('/users/:id', protectedRoute, apiLimiter, requirePermission('staff.manage'), updateStaffAccount)
router.post(
  '/users/:id/password',
  protectedRoute,
  apiLimiter,
  requirePermission('staff.reset_password'),
  resetStaffPassword
)
router.delete('/users/:id', protectedRoute, apiLimiter, requirePermission('staff.manage'), deactivateStaffAccount)

export default router