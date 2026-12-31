import { Router } from 'express'
import {
  listWorkspaces,
  getWorkspace,
  createWorkspace,
  updateWorkspace,
  deleteWorkspace,
  bulkDeleteWorkspaces,
  linkProject,
  unlinkProject,
} from '#controllers/workspaceController.js'
import {
  listMembers,
  addMember,
  updateMemberRole,
  removeMember,
  addMembersBulk,
} from '#controllers/workspaceMemberController.js'
import { requirePermission } from '#middlewares/authMiddleware.js'
import { requireWorkspaceAccess } from '#domain/workspaceAccess.js'
import {
  listTargetsWithProgress,
  createTarget,
  updateTarget,
  addTargetLog,
  deleteTargetLog,
  deleteTarget,
  bulkDeleteTargets,
  listTargetStaff,
} from '#controllers/targetController.js'
import boardRoutes from './boardRoutes.js'

// Mount SAU protectedRoute, ví dụ:
//   app.use('/api/v1/workspace', protectedRoute, workspaceRoutes)
const router = Router()

const manager = requirePermission('workspace.manage')
const targetManager = requirePermission('target.manage')
const leadOrAdmin = requireWorkspaceAccess(['ADMIN', 'LEAD'])
const anyMember = requireWorkspaceAccess()

// Chỉ tiêu (đăng ký TRƯỚC các route /:id để "targets" không bị hiểu là id workspace)
router.get('/targets', listTargetsWithProgress)
// Cần quyền target.manage để tạo và xóa chỉ tiêu
router.post('/targets', targetManager, createTarget)
router.post('/targets/bulk-delete', targetManager, bulkDeleteTargets)
// Controller tự trả danh sách rỗng cho người không phải admin / PM
router.get('/targets/staff', listTargetStaff)
// Người được giao hoặc admin / PM (kiểm tra trong controller)
router.post('/targets/:id/logs', addTargetLog)
// Sửa chỉ tiêu: cần quyền target.manage
router.patch('/targets/:id', targetManager, updateTarget)
// Xóa lượt nộp nhầm: admin / PM hoặc chính người nộp (kiểm tra trong controller)
router.delete('/targets/:id/logs/:logId', deleteTargetLog)
router.delete('/targets/:id', targetManager, deleteTarget)

// Danh sách workspace (/boards giữ lại làm alias cho FE cũ)
router.get('/', listWorkspaces)
router.get('/boards', listWorkspaces)
router.post('/', manager, createWorkspace)
router.post('/bulk-delete', manager, bulkDeleteWorkspaces)
router.post('/bulk-archive', manager, bulkDeleteWorkspaces)

// Một workspace
router.get('/:id', anyMember, getWorkspace)
router.patch('/:id', manager, leadOrAdmin, updateWorkspace)
router.delete('/:id', manager, leadOrAdmin, deleteWorkspace)

// Liên kết / gỡ liên kết dự án
router.put('/:id/project', manager, leadOrAdmin, linkProject)
router.delete('/:id/project', manager, leadOrAdmin, unlinkProject)

// Thành viên
router.get('/:id/members', anyMember, listMembers)
router.post('/:id/members', manager, leadOrAdmin, addMember)
router.patch('/:id/members/:memberId', manager, leadOrAdmin, updateMemberRole)
router.post('/:id/members/bulk', manager, leadOrAdmin, addMembersBulk)
router.delete('/:id/members/:memberId', manager, leadOrAdmin, removeMember)

// Bảng công việc & thẻ
router.use('/:id/board', boardRoutes)

export default router
