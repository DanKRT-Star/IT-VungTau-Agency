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
import { authorizeRole } from '#middlewares/authMiddleWare.js'

const router = Router()

// Danh sách gói có giá vốn: dev không được xem
router.get('/', authorizeRole('admin', 'pm'), getServices)
router.get('/packages', authorizeRole('admin', 'pm'), getServicePackages)
router.post('/packages/bulk-delete', authorizeRole('admin'), bulkRemoveServicePackages)
router.post('/', authorizeRole('admin', 'pm'), createService)
router.put('/:id', authorizeRole('admin', 'pm'), updateService)
router.delete('/:id', authorizeRole('admin'), deleteService)
router.post('/:id/packages', authorizeRole('admin', 'pm'), addServicePackage)
router.put('/:id/packages/:packageId', authorizeRole('admin', 'pm'), updateServicePackage)
router.delete('/:id/packages/:packageId', authorizeRole('admin'), removeServicePackage)

export default router