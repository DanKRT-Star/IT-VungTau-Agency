import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Workspace from '#models/Workspace.js'
import WorkspaceMember from '#models/WorkspaceMember.js'
import User from '#models/User.js'
import Card from '#models/Card.js'
import { fail, ok, send } from '#utils/response.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { WORKSPACE_MEMBER_ROLES, isManagerRole } from '#domain/workspaceAccess.js'
import { getWorkspaceMembersList } from '#services/workspaceService.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { hasPermission } from '#domain/permissions.js'
import { emitWorkspaceEvent, evictUserFromWorkspace } from '#modules/realtime/socketHub.js'
import { notifyUsers } from '#modules/notification/notificationService.js'

const actorOf = (req) => ({
  actorId: req.user?._id ? String(req.user._id) : null,
  actorName: req.user?.displayName || req.user?.username || 'Thành viên',
})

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

// Chỉ tài khoản có quyền project.lead mới làm lead được
const validateRoleForUser = (role, user) => {
  if (!WORKSPACE_MEMBER_ROLES.includes(role)) return 'Vai trò không hợp lệ'
  if (role === 'LEAD' && !hasPermission(user, 'project.lead')) return 'Tài khoản này không có quyền làm lead'
  return null
}

const LAST_LEAD_MESSAGE =
  'Đây là Lead duy nhất của workspace, hãy chỉ định Lead khác trước (hoặc nhờ quản trị viên)'

// Gọi trong transaction. Ghi vào workspace trước để hai Lead cùng rời một lúc bị xung đột ghi
const isLastLead = async (workspaceId, row, session) => {
  await Workspace.updateOne({ _id: workspaceId }, { $inc: { __v: 1 } }, { session })
  if (row.role !== 'LEAD') return false
  const others = await WorkspaceMember.find({ workspaceId, role: 'LEAD', _id: { $ne: row._id } })
    .populate('userId', 'isActive')
    .session(session)
    .lean()
  return !others.some((other) => other.userId && other.userId.isActive !== false)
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
    '_id username displayName role permissions'
  )
  if (!targetUser) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      'Không tìm thấy người dùng hoặc tài khoản đang bị khóa'
    )
  }
  if (hasPermission(targetUser, 'workspace.access_all')) {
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
  emitWorkspaceEvent(workspaceId, 'workspace:members_updated', {
    ...actorOf(req),
    summary: `đã thêm "${memberName}" vào workspace`,
  })
  await notifyUsers(
    [targetUser._id],
    {
      type: 'WORKSPACE_MEMBER',
      title: 'Bạn được thêm vào workspace mới',
      body: `${actorOf(req).actorName} đã thêm bạn vào workspace.`,
      link: `/workspace/${workspaceId}`,
    },
    { excludeUserId: req.user._id }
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
  // Phải lấy cả permissions: hasPermission() dựa vào đó (thiếu thì rơi về mẫu quyền theo role và kiểm sai)
  const user = await User.findById(row.userId)
    .select('displayName username role permissions isActive')
    .lean()
  if (!user) return fail(res, StatusCodes.BAD_REQUEST, 'Tài khoản không còn tồn tại')
  if (user.isActive === false) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Tài khoản đang bị khóa, không thể đổi vai trò')
  }

  const roleError = validateRoleForUser(nextRole, user)
  if (roleError) return fail(res, StatusCodes.BAD_REQUEST, roleError)

  if (row.role !== nextRole) {
    const previousRole = row.role
    let blocked = false
    let missingDuringRace = false
    await mongoose.connection.transaction(async (session) => {
      blocked = false
      missingDuringRace = false
      if (nextRole === 'VIEWER') {
        await Workspace.updateOne({ _id: workspaceId }, { $inc: { __v: 1 } }, { session })
      }
      const current = await WorkspaceMember.findOne({ _id: row._id, workspaceId }).session(session)
      if (!current) {
        missingDuringRace = true
        return
      }
      blocked = req.workspaceAccess.role !== 'ADMIN' && (await isLastLead(workspaceId, current, session))
      if (blocked) return
      current.role = nextRole
      await current.save({ session })
      if (nextRole === 'VIEWER') {
        // Hạ xuống VIEWER: gỡ phân công thẻ / task chưa hoàn thành để không bị tính KPI trễ hạn oan
        await Card.updateMany(
          { workspaceId },
          { $pull: { assignees: row.userId } },
          { session }
        )
        await Card.updateMany(
          { workspaceId, 'tasks.assigneeId': row.userId },
          { $set: { 'tasks.$[t].assigneeId': null } },
          { arrayFilters: [{ 't.assigneeId': row.userId, 't.isDone': { $ne: true } }], session }
        )
      }
    })
    if (missingDuringRace) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thành viên trong workspace')
    }
    if (blocked) return fail(res, StatusCodes.CONFLICT, LAST_LEAD_MESSAGE)
    await logMemberAction(
      req,
      'WORKSPACE_MEMBER_ROLE_UPDATE',
      `Đổi vai trò "${displayNameOf(user)}": ${previousRole} → ${nextRole}`,
      { workspaceId, userId: row.userId, from: previousRole, to: nextRole }
    )
    emitWorkspaceEvent(workspaceId, 'workspace:members_updated', {
      ...actorOf(req),
      summary: `đã đổi vai trò của "${displayNameOf(user)}"`,
    })
  }

  return ok(res, await getWorkspaceMembersList(workspaceId))
})

// DELETE /workspace/:id/members/:memberId
const removeMember = asyncHandler(async (req, res) => {
  const { workspaceId } = req.workspaceAccess
  if (!mongoose.isValidObjectId(req.params.memberId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thành viên trong workspace')
  }

  let removed = null
  let blocked = false
  await mongoose.connection.transaction(async (session) => {
    // Luôn khóa Workspace kể cả khi Admin xóa để tuần tự hóa với createCard / updateCard gán thành viên
    await Workspace.updateOne({ _id: workspaceId }, { $inc: { __v: 1 } }, { session })
    removed = await WorkspaceMember.findOne({ _id: req.params.memberId, workspaceId }).session(session)
    if (!removed) return
    blocked = req.workspaceAccess.role !== 'ADMIN' && (await isLastLead(workspaceId, removed, session))
    if (blocked) return
    await removed.deleteOne({ session })
    // Gỡ người này khỏi các thẻ / task trong cùng transaction. completedAssignees giữ nguyên để KPI cũ không đổi.
    await Card.updateMany({ workspaceId }, { $pull: { assignees: removed.userId } }, { session })
    await Card.updateMany(
      { workspaceId, 'tasks.assigneeId': removed.userId },
      { $set: { 'tasks.$[t].assigneeId': null } },
      { arrayFilters: [{ 't.assigneeId': removed.userId, 't.isDone': { $ne: true } }], session }
    )
  })
  if (blocked) return fail(res, StatusCodes.CONFLICT, LAST_LEAD_MESSAGE)
  if (!removed) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thành viên trong workspace')

  // Tra tên riêng kèm role/permissions để kiểm tra workspace.access_all chính xác khi đuổi khỏi phòng socket
  const removedUser = await User.findById(removed.userId)
    .select('displayName username role permissions')
    .lean()
  const memberName = displayNameOf(removedUser)

  await logMemberAction(
    req,
    'WORKSPACE_MEMBER_REMOVE',
    `Xóa thành viên "${memberName}" khỏi workspace`,
    { workspaceId, memberId: removed._id, userId: removed.userId, role: removed.role }
  )
  if (!hasPermission(removedUser, 'workspace.access_all')) {
    await evictUserFromWorkspace(workspaceId, removed.userId).catch(() => {})
  }
  emitWorkspaceEvent(workspaceId, 'workspace:members_updated', {
    ...actorOf(req),
    summary: `đã xóa "${memberName}" khỏi workspace`,
  })

  return ok(res, await getWorkspaceMembersList(workspaceId))
})

const MAX_BULK_MEMBERS = 50

// POST /workspace/:id/members/bulk
// body: { members: [{ userId, role? }, ...] }
const addMembersBulk = asyncHandler(async (req, res) => {
  const { workspaceId } = req.workspaceAccess
  const input = req.body?.members

  if (!Array.isArray(input) || input.length === 0) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Danh sách thành viên không hợp lệ')
  }
  if (input.length > MAX_BULK_MEMBERS) {
    return fail(res, StatusCodes.BAD_REQUEST, `Mỗi lượt mời tối đa ${MAX_BULK_MEMBERS} người`)
  }

  const skipped = [] // { userId, reason }

  // Chuẩn hóa + bỏ trùng + loại id sai định dạng
  const wanted = new Map() // userId -> role
  for (const item of input) {
    const userId = String(item?.userId ?? '')
    if (!mongoose.isValidObjectId(userId)) {
      skipped.push({ userId, reason: 'userId không hợp lệ' })
      continue
    }
    if (wanted.has(userId)) continue
    wanted.set(userId, item?.role ?? 'MEMBER')
  }

  const ids = [...wanted.keys()]
  const [users, existing] = await Promise.all([
    User.find({ _id: { $in: ids }, isActive: true }).select('_id username displayName role permissions').lean(),
    WorkspaceMember.find({ workspaceId, userId: { $in: ids } }).select('userId').lean(),
  ])
  const userById = new Map(users.map((u) => [String(u._id), u]))
  const existingIds = new Set(existing.map((row) => String(row.userId)))

  const toInsert = []
  for (const [userId, role] of wanted) {
    const user = userById.get(userId)
    if (!user) {
      skipped.push({ userId, reason: 'Không tìm thấy người dùng hoặc tài khoản đang bị khóa' })
    } else if (hasPermission(user, 'workspace.access_all')) {
      skipped.push({ userId, reason: 'Quản trị viên đã có toàn quyền trên mọi workspace' })
    } else if (existingIds.has(userId)) {
      skipped.push({ userId, reason: 'Đã có trong workspace' })
    } else {
      const roleError = validateRoleForUser(role, user)
      if (roleError) skipped.push({ userId, reason: roleError })
      else toInsert.push({ workspaceId, userId: user._id, role, addedBy: req.user?._id || null })
    }
  }

  let added = []
  if (toInsert.length > 0) {
    try {
      const inserted = await WorkspaceMember.insertMany(toInsert, { ordered: false })
      added = inserted.map((doc) => ({ userId: doc.userId, role: doc.role }))
    } catch (error) {
      // 11000: có người vừa được thêm ở request khác (race), bỏ qua và không đếm dư vào added
      const onlyDupWriteErrors =
        Array.isArray(error?.writeErrors) &&
        error.writeErrors.length > 0 &&
        error.writeErrors.every((e) => e.code === 11000)
      if (!(error?.code === 11000 && !Array.isArray(error?.writeErrors)) && !onlyDupWriteErrors) {
        throw error
      }
      if (Array.isArray(error?.writeErrors)) {
        const dupIndices = new Set(error.writeErrors.map((e) => e.index))
        for (let idx = 0; idx < toInsert.length; idx += 1) {
          if (dupIndices.has(idx)) {
            skipped.push({ userId: String(toInsert[idx].userId), reason: 'Đã có trong workspace' })
          } else {
            added.push({ userId: toInsert[idx].userId, role: toInsert[idx].role })
          }
        }
      } else if (Array.isArray(error?.insertedDocs)) {
        const insertedSet = new Set(error.insertedDocs.map((doc) => String(doc.userId)))
        for (const doc of toInsert) {
          if (insertedSet.has(String(doc.userId))) {
            added.push({ userId: doc.userId, role: doc.role })
          } else {
            skipped.push({ userId: String(doc.userId), reason: 'Đã có trong workspace' })
          }
        }
      }
    }
  }

  if (added.length > 0) {
    const names = added.map((doc) => displayNameOf(userById.get(String(doc.userId))))
    await logMemberAction(
      req,
      'WORKSPACE_MEMBER_ADD',
      `Thêm ${added.length} thành viên vào workspace: ${names.join(', ')}`,
      {
        workspaceId,
        members: added.map((doc) => ({ userId: doc.userId, role: doc.role })),
      }
    )
    emitWorkspaceEvent(workspaceId, 'workspace:members_updated', {
      ...actorOf(req),
      summary: `đã thêm ${added.length} thành viên vào workspace`,
    })
    await notifyUsers(
      added.map((doc) => doc.userId),
      {
        type: 'WORKSPACE_MEMBER',
        title: 'Bạn được thêm vào workspace mới',
        body: `${actorOf(req).actorName} đã thêm bạn vào workspace.`,
        link: `/workspace/${workspaceId}`,
      },
      { excludeUserId: req.user._id }
    )
  }

  // 201 nếu thêm được ít nhất 1 người, 200 nếu không ai được thêm
  return send(res, {
    data: {
      members: await getWorkspaceMembersList(workspaceId),
      addedCount: added.length,
      skipped,
    },
  }, added.length > 0 ? StatusCodes.CREATED : StatusCodes.OK)
})

export { listMembers, addMember, addMembersBulk, updateMemberRole, removeMember }
