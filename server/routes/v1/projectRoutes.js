import { Router } from 'express'
import {
  createProject,
  getProjects,
  getProjectById,
  updateProject,
  deleteProject,
  renewServiceItem,
  renewServiceItems,
  cancelServiceItem,
  undoCancelServiceItem,
  runReminderCheck,
  addProjectMember,
  removeProjectMember,
  updateProjectStatus,
  updateProjectDeadline,
} from '#controllers/projectController.js'
import { authorizeRole } from '#middlewares/authMiddleWare.js'
import { requireProjectAccess } from '#utils/projectAccess.js'
import boardRoutes from './boardRoutes.js'

// Router này phải được mount SAU protectedRoute (ví dụ app.use('/api/v1/projects', protectedRoute, router))
// vì các middleware bên dưới đều dùng req.user.
const router = Router()

const leadOrAdmin = requireProjectAccess(['ADMIN', 'LEAD'])

// Danh sách: controller tự lọc theo phạm vi của người dùng
router.get('/', authorizeRole('admin', 'pm', 'dev'), getProjects)
router.post('/', authorizeRole('admin', 'pm'), createProject)
router.post('/reminders/run', authorizeRole('admin'), runReminderCheck)

// Chi tiết: admin, lead hoặc member của dự án (member nhận bản đã lược bỏ tài chính)
router.get('/:id', requireProjectAccess(), getProjectById)
router.put('/:id', authorizeRole('admin', 'pm'), leadOrAdmin, updateProject)
router.delete('/:id', authorizeRole('admin'), deleteProject)

// Đổi trạng thái dự án (nháp, hoạt động, tạm dừng, hoàn thành, hủy): admin hoặc lead
router.patch('/:id/status', authorizeRole('admin', 'pm'), leadOrAdmin, updateProjectStatus)

// Đặt / đổi hạn bàn giao dự kiến: admin hoặc lead
router.patch('/:id/deadline', authorizeRole('admin', 'pm'), leadOrAdmin, updateProjectDeadline)

// Thao tác trên từng gói dịch vụ của dự án: chỉ admin hoặc lead
router.post('/:id/items/renew', authorizeRole('admin', 'pm'), leadOrAdmin, renewServiceItems)
router.post(
  '/:id/items/:itemId/renew',
  authorizeRole('admin', 'pm'),
  leadOrAdmin,
  renewServiceItem
)
router.post(
  '/:id/items/:itemId/cancel',
  authorizeRole('admin', 'pm'),
  leadOrAdmin,
  cancelServiceItem
)
router.post(
  '/:id/items/:itemId/undo-cancel',
  authorizeRole('admin', 'pm'),
  leadOrAdmin,
  undoCancelServiceItem
)

router.post(
  '/:id/members', 
  authorizeRole('admin', 'pm'), 
  leadOrAdmin, 
  addProjectMember
)

router.delete(
  '/:id/members/:memberId',
  authorizeRole('admin', 'pm'),
  leadOrAdmin,
  removeProjectMember
)

// Bảng công việc của dự án: /projects/:id/board/...
router.use('/:id/board', boardRoutes)

export default router