import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Workspace from '#models/Workspace.js'
import WorkspaceMember from '#models/WorkspaceMember.js'
import Project from '#models/Project.js'
import { fail } from '#utils/response.js'
import { requirePermission } from '#middlewares/authMiddleware.js'
import { hasPermission } from '#domain/permissions.js'
import { asyncHandler } from '#utils/asyncHandler.js'

// Vai trò của một người trong một workspace:
//   ADMIN  : người có quyền workspace.access_all (admin hệ thống), thấy và làm mọi thứ (không cần là thành viên)
//   LEAD   : người phụ trách workspace (WorkspaceMember.role = LEAD)
//   MEMBER : thành viên làm việc (được gán thẻ, kéo thẻ của mình...)
//   VIEWER : chỉ xem
//   null   : không liên quan đến workspace

export const WORKSPACE_MEMBER_ROLES = ['LEAD', 'MEMBER', 'VIEWER']
export const WORKSPACE_ACCESS_ROLES = ['ADMIN', ...WORKSPACE_MEMBER_ROLES]

export const resolveWorkspaceRole = async (user, workspaceId) => {
  if (hasPermission(user, 'workspace.access_all')) return 'ADMIN'
  const row = await WorkspaceMember.findOne({ workspaceId, userId: user._id }).select('role').lean()
  return row?.role ?? null
}

// Dùng cho danh sách: filter Mongo giới hạn các workspace người dùng được thấy
export const getWorkspaceScope = async (user) => {
  if (hasPermission(user, 'workspace.access_all')) return { filter: {} }
  const ids = await WorkspaceMember.distinct('workspaceId', { userId: user._id })
  return { filter: { _id: { $in: ids } } }
}

// Middleware cho các route có :id là id workspace.
// allowedRoles mặc định cho mọi người có liên quan; truyền ['ADMIN', 'LEAD'] cho thao tác quản lý.
export const requireWorkspaceAccess = (allowedRoles = WORKSPACE_ACCESS_ROLES) =>
  asyncHandler(async (req, res, next) => {
    if (!/^[0-9a-fA-F]{24}$/.test(String(req.params.id || ''))) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy workspace')
    }
    const workspace = await Workspace.findOne({ _id: req.params.id, archivedAt: null })
      .select('_id projectId')
      .lean()
    if (!workspace) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy workspace')

    const role = await resolveWorkspaceRole(req.user, workspace._id)

    // Không liên quan: trả 404 để không lộ việc workspace có tồn tại
    if (!role) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy workspace')
    if (!allowedRoles.includes(role)) {
      return fail(res, StatusCodes.FORBIDDEN, 'Bạn không có quyền thực hiện thao tác này')
    }

    req.workspaceAccess = {
      workspaceId: workspace._id,
      projectId: workspace.projectId ?? null,
      role,
    }
    next()
  })

// Thao tác quản lý workspace: cần quyền workspace.manage và (workspace.access_all hoặc lead của workspace)
export const requireWorkspaceManager = [
  requirePermission('workspace.manage'),
  requireWorkspaceAccess(['ADMIN', 'LEAD']),
]

// Vai trò có quyền quản lý (xem toàn bộ, sửa, kéo thẻ tự do)
export const isManagerRole = (role) => role === 'ADMIN' || role === 'LEAD'

// Có được quản lý workspace không: toàn quyền (ADMIN), hoặc có workspace.manage và là lead của workspace
export const canManageWorkspace = (user, role) =>
  role === 'ADMIN' || (role === 'LEAD' && hasPermission(user, 'workspace.manage'))

// Workspace liên kết với dự án đã hoàn thành / hủy thì chặn thao tác ghi lên bảng.
// Workspace độc lập (không có dự án) luôn mở.
export const requireWorkspaceOpen = asyncHandler(async (req, res, next) => {
  const projectId = req.workspaceAccess?.projectId
  if (projectId) {
    const project = await Project.findById(projectId).select('status archivedAt').lean()
    if (project && !project.archivedAt && ['COMPLETED', 'CANCELLED'].includes(project.status)) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        'Dự án liên kết đã hoàn thành hoặc hủy, không thể thực hiện thao tác chỉnh sửa'
      )
    }
  }
  next()
})
