import { Router } from 'express'
import { getAuditLogs } from '#controllers/auditController.js'
import { authorizeRole } from '#middlewares/authMiddleWare.js'

const router = Router()

router.get('/', authorizeRole('admin'), getAuditLogs)

export default router
