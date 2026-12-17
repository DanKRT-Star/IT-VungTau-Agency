import { Router } from 'express'
import {
  createSupporter,
  getSupporters,
  updateSupporter,
  deleteSupporter,
  bulkDeleteSupporters,
} from '#controllers/supporterController.js'
import { authorizeRole } from '#middlewares/authMiddleWare.js'

const router = Router()

// Thông tin liên hệ người hỗ trợ của nhà cung cấp: dev không được xem
router.get('/', authorizeRole('admin', 'pm'), getSupporters)
router.post('/', authorizeRole('admin', 'pm'), createSupporter)
router.post('/bulk-delete', authorizeRole('admin'), bulkDeleteSupporters)
router.put('/:id', authorizeRole('admin', 'pm'), updateSupporter)
router.delete('/:id', authorizeRole('admin'), deleteSupporter)

export default router