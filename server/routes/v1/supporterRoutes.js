import { Router } from 'express'
import {
  createSupporter,
  getSupporters,
  updateSupporter,
  deleteSupporter,
  bulkDeleteSupporters,
} from '#controllers/supporterController.js'
import { requirePermission } from '#middlewares/authMiddleware.js'

const router = Router()

// Thông tin liên hệ người hỗ trợ của nhà cung cấp: dev không được xem
router.get('/', requirePermission('supporter.view'), getSupporters)
router.post('/', requirePermission('supporter.manage'), createSupporter)
router.post('/bulk-delete', requirePermission('supporter.delete'), bulkDeleteSupporters)
router.put('/:id', requirePermission('supporter.manage'), updateSupporter)
router.delete('/:id', requirePermission('supporter.delete'), deleteSupporter)

export default router