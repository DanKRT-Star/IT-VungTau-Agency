import { Router } from 'express'
import { listWorkspaceBoards } from '#controllers/workspaceController.js'
import { authorizeRole } from '#middlewares/authMiddleWare.js'
import {
  listTargetsWithProgress,
  createTarget,
  addTargetLog,
  archiveTarget,
  listTargetStaff,
} from '#controllers/targetController.js'

// Mount SAU protectedRoute, ví dụ:
//   app.use('/api/v1/workspace', protectedRoute, workspaceRoutes)
const router = Router()

router.get('/boards', listWorkspaceBoards)

router.get('/targets', listTargetsWithProgress)
// Chỉ admin / PM được tạo và lưu trữ chỉ tiêu
router.post('/targets', authorizeRole('admin', 'pm'), createTarget)
// Controller tự trả danh sách rỗng cho người không phải admin / PM
router.get('/targets/staff', listTargetStaff)
// Người được giao hoặc admin / PM (kiểm tra trong controller)
router.post('/targets/:id/logs', addTargetLog)
router.delete('/targets/:id', authorizeRole('admin', 'pm'), archiveTarget)

export default router
