import { Router } from 'express'
import {
  signIn,
  signOut,
  refreshToken,
  createStaffAccount,
  deactivateStaffAccount,
  getStaffAccounts,
  updateStaffAccount,
} from '#controllers/authController.js'
import { getMe, changePassword } from '#controllers/profileController.js'
import { protectedRoute, authorizeRole } from '#middlewares/authMiddleWare.js'
import { signInLimiter, refreshLimiter } from '#middlewares/rateLimiter.js'
import {
  getStaffPresence,
  recordPresenceHeartbeat,
} from '#controllers/staffPresenceController.js'
import {
  exportAllKpi,
  exportMyKpi,
  exportStaffKpi,
  getMyKpi,
  getStaffKpi,
} from '#controllers/staffKpiController.js'

const router = Router()

// Công khai
router.post('/signin', signInLimiter, signIn)
router.post('/signout', signOut)
router.post('/refresh', refreshLimiter, refreshToken)

// Người dùng đã đăng nhập
router.get('/me', protectedRoute, getMe)
router.post('/change-password', protectedRoute, changePassword)
router.post('/presence', protectedRoute, authorizeRole('pm', 'dev'), recordPresenceHeartbeat)
// PM / dev xem và xuất KPI của chính mình
router.get('/me/kpi', protectedRoute, authorizeRole('pm', 'dev'), getMyKpi)
router.get('/me/kpi/export', protectedRoute, authorizeRole('pm', 'dev'), exportMyKpi)

// Chỉ admin mới được quản lý tài khoản nội bộ
router.post('/users', protectedRoute, authorizeRole('admin'), createStaffAccount)
router.get('/users', protectedRoute, authorizeRole('admin', 'pm'), getStaffAccounts)
// Đặt trước các route có :id để 'kpi' không bị hiểu là một id
router.get('/users/kpi/export', protectedRoute, authorizeRole('admin'), exportAllKpi)
router.get('/users/:id/presence', protectedRoute, authorizeRole('admin'), getStaffPresence)
router.get('/users/:id/kpi', protectedRoute, authorizeRole('admin'), getStaffKpi)
router.get('/users/:id/kpi/export', protectedRoute, authorizeRole('admin'), exportStaffKpi)
router.patch('/users/:id', protectedRoute, authorizeRole('admin'), updateStaffAccount)
router.delete('/users/:id', protectedRoute, authorizeRole('admin'), deactivateStaffAccount)

export default router