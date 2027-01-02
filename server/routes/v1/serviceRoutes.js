import { Router } from 'express'
import {
  createService,
  getServices,
  getServicePackages,
  updateService,
  deleteService,
  addServicePackage,
  updateServicePackage,
  removeServicePackage,
  bulkRemoveServicePackages,
} from '#controllers/serviceController.js'
import { requirePermission } from '#middlewares/authMiddleware.js'

const router = Router()

// Danh sách gói có giá vốn: dev không được xem
router.get('/', requirePermission('service.view'), getServices)
router.get('/packages', requirePermission('service.view'), getServicePackages)
router.post('/packages/bulk-delete', requirePermission('service.delete'), bulkRemoveServicePackages)
router.post('/', requirePermission('service.manage'), createService)
router.put('/:id', requirePermission('service.manage'), updateService)
router.delete('/:id', requirePermission('service.delete'), deleteService)
router.post('/:id/packages', requirePermission('service.manage'), addServicePackage)
router.put('/:id/packages/:packageId', requirePermission('service.manage'), updateServicePackage)
router.delete('/:id/packages/:packageId', requirePermission('service.delete'), removeServicePackage)

export default router