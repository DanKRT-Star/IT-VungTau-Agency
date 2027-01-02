import { Router } from 'express'
import {
  createProject,
  getProjects,
  getProjectById,
  updateProject,
  deleteProject,
  bulkDeleteProjects,
} from '#controllers/projectController.js'
import {
  addServiceItems,
  renewServiceItem,
  renewServiceItems,
  removeItemRenewal,
  cancelServiceItem,
  undoCancelServiceItem,
  runReminderCheck,
} from '#controllers/projectItemController.js'
import {
  updateProjectStatus,
  updateProjectDeadline,
  updateProjectHandover,
} from '#controllers/projectStatusController.js'
import { requirePermission } from '#middlewares/authMiddleware.js'
import {
  requireProjectAccess,
  requireProjectNotCancelled,
  requireProjectOpen,
} from '#domain/projectAccess.js'

const router = Router()

const leadOrAdmin = requireProjectAccess(['ADMIN', 'LEAD'])

router.get('/', requirePermission('project.view'), getProjects)
router.post('/', requirePermission('project.create'), createProject)
router.post('/bulk-delete', requirePermission('project.delete'), bulkDeleteProjects)
router.post('/reminders/run', requirePermission('project.run_reminders'), runReminderCheck)

router.get('/:id', requirePermission('project.view'), requireProjectAccess(), getProjectById)
router.put('/:id', requirePermission('project.manage'), leadOrAdmin, requireProjectOpen, updateProject)
// Xóa: cùng phạm vi với sửa (view_all hoặc là Lead của dự án)
router.delete('/:id', requirePermission('project.delete'), leadOrAdmin, deleteProject)

router.patch('/:id/status', requirePermission('project.manage'), leadOrAdmin, updateProjectStatus)
router.patch('/:id/deadline', requirePermission('project.manage'), leadOrAdmin, requireProjectOpen, updateProjectDeadline)
router.patch('/:id/handover', requirePermission('project.manage'), leadOrAdmin, requireProjectNotCancelled, updateProjectHandover)

router.post(
  '/:id/items',
  requirePermission('project.manage'),
  leadOrAdmin,
  requireProjectNotCancelled,
  addServiceItems
)
router.post(
  '/:id/items/renew',
  requirePermission('project.manage'),
  leadOrAdmin,
  requireProjectNotCancelled,
  renewServiceItems
)
router.post(
  '/:id/items/:itemId/renew',
  requirePermission('project.manage'),
  leadOrAdmin,
  requireProjectNotCancelled,
  renewServiceItem
)
router.delete(
  '/:id/items/:itemId/renewals/:renewalId',
  requirePermission('project.manage'),
  leadOrAdmin,
  requireProjectNotCancelled,
  removeItemRenewal
)
router.post(
  '/:id/items/:itemId/cancel',
  requirePermission('project.manage'),
  leadOrAdmin,
  requireProjectNotCancelled,
  cancelServiceItem
)
router.post(
  '/:id/items/:itemId/undo-cancel',
  requirePermission('project.manage'),
  leadOrAdmin,
  requireProjectNotCancelled,
  undoCancelServiceItem
)

// Thành viên và bảng công việc đã chuyển sang workspace: xem routes/workspaceRoute.js

export default router