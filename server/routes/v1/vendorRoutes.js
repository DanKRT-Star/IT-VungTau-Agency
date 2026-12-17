import { Router } from 'express'
import {
  createVendor,
  getVendors,
  getVendorById,
  updateVendor,
  deleteVendor,
  bulkDeleteVendors,
} from '#controllers/vendorController.js'
import { authorizeRole } from '#middlewares/authMiddleWare.js'

const router = Router()

// Thông tin nhà cung cấp (mã số thuế, người hỗ trợ): dev không được xem
router.get('/', authorizeRole('admin', 'pm'), getVendors)
router.get('/:id', authorizeRole('admin', 'pm'), getVendorById)
router.post('/', authorizeRole('admin', 'pm'), createVendor)
router.post('/bulk-delete', authorizeRole('admin'), bulkDeleteVendors)
router.put('/:id', authorizeRole('admin', 'pm'), updateVendor)
router.delete('/:id', authorizeRole('admin'), deleteVendor)

export default router