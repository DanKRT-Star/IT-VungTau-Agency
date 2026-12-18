import { Router } from 'express'
import { getAuditLogs } from '#controllers/auditController.js'
import { requirePermission } from '#middlewares/authMiddleWare.js'

const router = Router()

router.get('/', requirePermission('audit.view'), getAuditLogs)

export default router
