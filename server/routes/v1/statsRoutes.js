import { Router } from 'express'
import { getOverview } from '#controllers/statsController.js'
import { authorizeRole } from '#middlewares/authMiddleWare.js'

const router = Router()

router.get('/overview', authorizeRole('admin', 'pm'), getOverview)

export default router