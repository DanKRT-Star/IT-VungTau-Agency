import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Workspace from '#models/Workspace.js'
import WorkspaceMember from '#models/WorkspaceMember.js'
import User from '#models/User.js'
import Card from '#models/Card.js'
import { fail, ok } from '#utils/response.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { WORKSPACE_MEMBER_ROLES, isManagerRole } from '#utils/workspaceAccess.js'
import { getWorkspaceMembersList } from '#services/workspaceService.js'
import { asyncHandler } from '#utils/asyncHandler.js'

const displayNameOf = (user) =>
  user ? user.displayName || user.username : 'Tài khoản không còn tồn tại'

const logMemberAction = async (req, action, summary, details) => {
  const workspace = await Workspace.findById(req.workspaceAccess.workspaceId).select('name').lean()
  await recordAuditLog({
    req,
    action,
    targetType: 'Workspace',
    targetId: req.workspaceAccess.workspaceId,
    targetName: workspace?.name || '',
    summary,
    details,
  })
}

// Chỉ tài khoản PM mới làm lead được (khớp authorizeRole('admin', 'pm') ở route quản lý)
const validateRoleForUser = (role, user) => {
  if (!WORKSPACE_MEMBER_ROLES.includes(role)) return 'Vai trò không hợp lệ'
  if (role === 'LEAD' && user.role !== 'pm') return 'Chỉ tài khoản PM mới được làm lead'
  return null
}

// GET /workspace/:id/members
// Chỉ admin / lead thấy email thành viên
const listMembers = asyncHandler(async (req, res) => {
  const { workspaceId, role } = req.workspaceAccess
  const members = await getWorkspaceMembersList(workspaceId, {
    includeEmail: isManagerRole(role),
  })
  return ok(res, members)
})

// POST /workspace/:id/members   body: { userId, role? }   (role: LEAD | MEMBER | VIEWER, mặc định MEMBER)
const addMember = asyncHandler(async (req, res) => {
  const { workspaceId } = req.workspaceAccess
  const { userId } = req.body || {}
  const memberRole = req.body?.role ?? 'MEMBER'

  if (!userId || !mongoose.isValidObjectId(userId)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'userId không hợp lệ')
  }

  const targetUser = await User.findOne({ _id: userId, isActive: true }).select(
    '_id username displayName role'
  )
  if (!targetUser) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      'Không tìm thấy người dùng hoặc tài khoản đang bị khóa'
    )
  }
  if (targetUser.role === 'admin') {
    return fail(res, StatusCodes.BAD_REQUEST, 'Quản trị viên đã có toàn quyền trên mọi workspace')
  }

  const roleError = validateRoleForUser(memberRole, targetUser)
  if (roleError) return fail(res, StatusCodes.BAD_REQUEST, roleError)

  try {
    await WorkspaceMember.create({
      workspaceId,
      userId: targetUser._id,
      role: memberRole,
      addedBy: req.user?._id || null,
    })
  } catch (error) {
    if (error?.code === 11000) {
      return fail(res, StatusCodes.CONFLICT, 'Người dùng đã có trong workspace')
    }
    throw error
  }

  const memberName = displayNameOf(targetUser)
  await logMemberAction(
    req,
    'WORKSPACE_MEMBER_ADD',
    `Thêm thành viên "${memberName}" vào workspace`,
    { workspaceId, userId: targetUser._id, role: memberRole }
  )

  return ok(res, await getWorkspaceMembersList(workspaceId), StatusCodes.CREATED)
})

// PATCH /workspace/:id/members/:memberId   body: { role }
const updateMemberRole = asyncHandler(async (req, res) => {
  const { workspaceId } = req.workspaceAccess
  if (!mongoose.isValidObjectId(req.params.memberId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thành viên trong workspace')
  }

  // Lọc thêm workspaceId để không thể sửa thành viên của workspace khác bằng cách đổi :id trên URL
  const row = await WorkspaceMember.findOne({ _id: req.params.memberId, workspaceId })
  if (!row) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thành viên trong workspace')

  const nextRole = req.body?.role
  const user = await User.findById(row.userId).select('displayName username role').lean()
  if (!user) return fail(res, StatusCodes.BAD_REQUEST, 'Tài khoản không còn tồn tại')

  const roleError = validateRoleForUser(nextRole, user)
  if (roleError) return fail(res, StatusCodes.BAD_REQUEST, roleError)

  if (row.role !== nextRole) {
    const previousRole = row.role
    row.role = nextRole
    await row.save()
    await logMemberAction(
      req,
      'WORKSPACE_MEMBER_ROLE_UPDATE',
      `Đổi vai trò "${displayNameOf(user)}": ${previousRole} → ${nextRole}`,
      { workspaceId, userId: row.userId, from: previousRole, to: nextRole }
    )
  }

  return ok(res, await getWorkspaceMembersList(workspaceId))
})

// DELETE /workspace/:id/members/:memberId
const removeMember = asyncHandler(async (req, res) => {
  const { workspaceId } = req.workspaceAccess
  if (!mongoose.isValidObjectId(req.params.memberId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thành viên trong workspace')
  }

  const removed = await WorkspaceMember.findOneAndDelete({
    _id: req.params.memberId,
    workspaceId,
  })
  if (!removed) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thành viên trong workspace')

  // Gỡ người này khỏi các thẻ / task trong bảng. completedAssignees giữ nguyên để KPI cũ không đổi.
  await Card.updateMany({ workspaceId }, { $pull: { assignees: removed.userId } })
  await Card.updateMany(
    { workspaceId, 'tasks.assigneeId': removed.userId },
    { $set: { 'tasks.$[t].assigneeId': null } },
    { arrayFilters: [{ 't.assigneeId': removed.userId }] }
  )

  // Tra tên riêng (không populate) để vẫn ghi log được nếu tài khoản không còn tồn tại
  const removedUser = await User.findById(removed.userId).select('displayName username').lean()
  const memberName = displayNameOf(removedUser)

  await logMemberAction(
    req,
    'WORKSPACE_MEMBER_REMOVE',
    `Xóa thành viên "${memberName}" khỏi workspace`,
    { workspaceId, memberId: removed._id, userId: removed.userId, role: removed.role }
  )

  return ok(res, await getWorkspaceMembersList(workspaceId))
})

export { listMembers, addMember, updateMemberRole, removeMember }
