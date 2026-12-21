import { Router } from 'express'
import { getOverview } from '#controllers/statsController.js'
import { requirePermission } from '#middlewares/authMiddleware.js'

const router = Router()

router.get('/overview', requirePermission('stats.view'), getOverview)

export default router