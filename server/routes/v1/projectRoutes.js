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
  cancelServiceItem,
  undoCancelServiceItem,
  runReminderCheck,
} from '#controllers/projectItemController.js'
import {
  updateProjectStatus,
  updateProjectDeadline,
} from '#controllers/projectStatusController.js'
import { requirePermission } from '#middlewares/authMiddleWare.js'
import { requireProjectAccess } from '#utils/projectAccess.js'

const router = Router()

const leadOrAdmin = requireProjectAccess(['ADMIN', 'LEAD'])

router.get('/', requirePermission('project.view'), getProjects)
router.post('/', requirePermission('project.create'), createProject)
router.post('/bulk-delete', requirePermission('project.delete'), bulkDeleteProjects)
router.post('/reminders/run', requirePermission('project.run_reminders'), runReminderCheck)

router.get('/:id', requireProjectAccess(), getProjectById)
router.put('/:id', requirePermission('project.manage'), leadOrAdmin, updateProject)
router.delete('/:id', requirePermission('project.delete'), deleteProject)

router.patch('/:id/status', requirePermission('project.manage'), leadOrAdmin, updateProjectStatus)
router.patch('/:id/deadline', requirePermission('project.manage'), leadOrAdmin, updateProjectDeadline)

router.post('/:id/items', requirePermission('project.manage'), leadOrAdmin, addServiceItems)
router.post('/:id/items/renew', requirePermission('project.manage'), leadOrAdmin, renewServiceItems)
router.post('/:id/items/:itemId/renew', requirePermission('project.manage'), leadOrAdmin, renewServiceItem)
router.post('/:id/items/:itemId/cancel', requirePermission('project.manage'), leadOrAdmin, cancelServiceItem)
router.post(
  '/:id/items/:itemId/undo-cancel',
  requirePermission('project.manage'),
  leadOrAdmin,
  undoCancelServiceItem
)

// Thành viên và bảng công việc đã chuyển sang workspace: xem routes/workspaceRoute.js

export default router