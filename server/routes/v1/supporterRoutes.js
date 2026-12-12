import { Router } from 'express'
import {
  createSupporter,
  getSupporters,
  updateSupporter,
  deleteSupporter,
} from '#controllers/supporterController.js'
import { authorizeRole } from '#middlewares/authMiddleWare.js'

const router = Router()

router.get('/', getSupporters)
router.post('/', authorizeRole('admin', 'pm'), createSupporter)
router.put('/:id', authorizeRole('admin', 'pm'), updateSupporter)
router.delete('/:id', authorizeRole('admin'), deleteSupporter)

export default router