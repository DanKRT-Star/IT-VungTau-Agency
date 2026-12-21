import { Router } from 'express'
import { getOverview } from '#controllers/statsController.js'
import { requirePermission } from '#middlewares/authMiddleware.js'
import { heavyLimiter } from '#middlewares/rateLimiter.js'

const router = Router()

router.get('/overview', heavyLimiter, requirePermission('stats.view'), getOverview)

export default router