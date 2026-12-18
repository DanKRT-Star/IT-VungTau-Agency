import { Router } from 'express'
import {
  createVendor,
  getVendors,
  getVendorById,
  updateVendor,
  deleteVendor,
  bulkDeleteVendors,
} from '#controllers/vendorController.js'
import { requirePermission } from '#middlewares/authMiddleWare.js'

const router = Router()

// Thông tin nhà cung cấp (mã số thuế, người hỗ trợ): dev không được xem
router.get('/', requirePermission('vendor.view'), getVendors)
router.get('/:id', requirePermission('vendor.view'), getVendorById)
router.post('/', requirePermission('vendor.manage'), createVendor)
router.post('/bulk-delete', requirePermission('vendor.delete'), bulkDeleteVendors)
router.put('/:id', requirePermission('vendor.manage'), updateVendor)
router.delete('/:id', requirePermission('vendor.delete'), deleteVendor)

export default router