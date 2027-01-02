import { Router } from 'express'
import { getMyOverview, getOverview } from '#controllers/statsController.js'
import { requirePermission } from '#middlewares/authMiddleware.js'
import { heavyLimiter } from '#middlewares/rateLimiter.js'

const router = Router()

router.get('/my-overview', heavyLimiter, getMyOverview)
router.get(
  '/overview',
  heavyLimiter,
  requirePermission('stats.view'),
  requirePermission('invoice.view'),
  getOverview
)

export default router