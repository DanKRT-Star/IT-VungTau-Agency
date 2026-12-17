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
import { authorizeRole } from '#middlewares/authMiddleWare.js'
import { requireProjectAccess } from '#utils/projectAccess.js'

const router = Router()

const leadOrAdmin = requireProjectAccess(['ADMIN', 'LEAD'])

router.get('/', authorizeRole('admin', 'pm', 'dev'), getProjects)
router.post('/', authorizeRole('admin', 'pm'), createProject)
router.post('/bulk-delete', authorizeRole('admin'), bulkDeleteProjects)
router.post('/reminders/run', authorizeRole('admin'), runReminderCheck)

router.get('/:id', requireProjectAccess(), getProjectById)
router.put('/:id', authorizeRole('admin', 'pm'), leadOrAdmin, updateProject)
router.delete('/:id', authorizeRole('admin'), deleteProject)

router.patch('/:id/status', authorizeRole('admin', 'pm'), leadOrAdmin, updateProjectStatus)
router.patch('/:id/deadline', authorizeRole('admin', 'pm'), leadOrAdmin, updateProjectDeadline)

router.post('/:id/items', authorizeRole('admin', 'pm'), leadOrAdmin, addServiceItems)
router.post('/:id/items/renew', authorizeRole('admin', 'pm'), leadOrAdmin, renewServiceItems)
router.post('/:id/items/:itemId/renew', authorizeRole('admin', 'pm'), leadOrAdmin, renewServiceItem)
router.post('/:id/items/:itemId/cancel', authorizeRole('admin', 'pm'), leadOrAdmin, cancelServiceItem)
router.post(
  '/:id/items/:itemId/undo-cancel',
  authorizeRole('admin', 'pm'),
  leadOrAdmin,
  undoCancelServiceItem
)

// Thành viên và bảng công việc đã chuyển sang workspace: xem routes/workspaceRoute.js

export default router