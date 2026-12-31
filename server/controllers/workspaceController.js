import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Project from '#models/Project.js'
import Customer from '#models/Customer.js'
import Workspace from '#models/Workspace.js'
import WorkspaceMember from '#models/WorkspaceMember.js'
import Board from '#models/Board.js'
import User from '#models/User.js'
import { canManageProject } from '#domain/projectAccess.js'
import { hasPermission } from '#domain/permissions.js'
import {
  getWorkspaceScope,
  resolveWorkspaceRole,
  canManageWorkspace,
} from '#domain/workspaceAccess.js'
import { ensureBoard, serializeBoard } from '#domain/board.js'
import { sameId } from '#utils/ids.js'
import { fail, ok, okPaged } from '#utils/response.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { SYSTEM_ACTOR_NAME } from '#utils/constants.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { parseBulkIds, partitionObjectIds, respondBulkDelete } from '#utils/bulkDelete.js'
import {
  buildPaginationMeta,
  buildSearchRegex,
  getAsString,
  parsePagination,
  readSearchQuery,
} from '#utils/pagination.js'
import {
  closeWorkspaceProjectLink,
  createWorkspaceWithLead,
  deleteWorkspaceCascade,
  linkedProjectPopulate,
  openWorkspaceProjectLink,
  serializeLinkedProject,
  loadWorkspaceMeta,
  ensureProjectLeadMember,
} from '#services/workspaceService.js'
import { emitWorkspaceEvent, evictWorkspaceRoom } from '#modules/realtime/socketHub.js'

const actorOf = (req) => ({
  actorId: req.user?._id ? String(req.user._id) : null,
  actorName: req.user?.displayName || req.user?.username || 'Thành viên',
})

const MAX_NAME_LENGTH = 100
const MAX_DESCRIPTION_LENGTH = 1000

const normalizeName = (value) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''

const handle = (fn) =>
  asyncHandler(fn, {
    conflictMessage: 'Workspace vừa được người khác thay đổi, vui lòng tải lại trang',
  })

const logWorkspaceAction = (req, action, workspace, summary, details) =>
  recordAuditLog({
    req,
    action,
    targetType: 'Workspace',
    targetId: workspace._id,
    targetName: workspace.name || '',
    summary,
    details,
  })

// Ghi lịch sử vào dự án khi liên kết / gỡ liên kết (dùng $push để không phải validate lại cả dự án)
const pushProjectHistory = (req, projectId, summary, detail) =>
  Project.updateOne(
    { _id: projectId },
    {
      $push: {
        history: {
          updatedBy: req.user?.displayName || SYSTEM_ACTOR_NAME,
          summary,
          changes: [{ detail }],
        },
      },
    }
  )

// Kiểm tra dự án có thể liên kết với workspace không (dùng chung cho tạo mới và liên kết sau)
const assertLinkableProject = async (user, projectId, excludeWorkspaceId = null) => {
  if (!mongoose.isValidObjectId(projectId)) {
    return { status: StatusCodes.NOT_FOUND, error: 'Không tìm thấy dự án' }
  }
  const project = await Project.findOne({ _id: projectId, archivedAt: null }).select(
    'projectName leadId'
  )
  if (!project) return { status: StatusCodes.NOT_FOUND, error: 'Không tìm thấy dự án' }

  const isLead = !!project.leadId && sameId(project.leadId, user._id)
  if (!canManageProject(user, isLead)) {
    return {
      status: StatusCodes.FORBIDDEN,
      error: 'Bạn chỉ được liên kết workspace với dự án do mình quản lý',
    }
  }

  const taken = await Workspace.exists({
    projectId: project._id,
    archivedAt: null,
    ...(excludeWorkspaceId ? { _id: { $ne: excludeWorkspaceId } } : {}),
  })
  if (taken) return { status: StatusCodes.CONFLICT, error: 'Dự án đã có workspace liên kết' }

  return { project }
}

const respondWithMeta = async (req, res, workspaceId, role, status = StatusCodes.OK) => {
  const { members, ...meta } = await loadWorkspaceMeta(workspaceId, req.user, role)
  return ok(res, { ...meta, members }, status)
}

const PROJECT_STATUSES = ['DRAFT', 'ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED']

// GET /workspace   (alias cũ: GET /workspace/boards)
// Danh sách workspace người dùng được thấy, kèm các cột của bảng để vẽ thẻ tóm tắt.
const listWorkspaces = handle(async (req, res) => {
  const paging = parsePagination(req.query, { defaultPageSize: 12 })
  if (paging.error) return fail(res, StatusCodes.BAD_REQUEST, paging.error)

  const search = readSearchQuery(req.query.q)
  if (search.error) return fail(res, StatusCodes.BAD_REQUEST, search.error)

  const { filter: scopeFilter } = await getWorkspaceScope(req.user)
  const conditions = [{ archivedAt: null }]
  if (Object.keys(scopeFilter).length > 0) conditions.push(scopeFilter)

  const projectIdParam = getAsString(req.query.projectId)
  if (projectIdParam && mongoose.isValidObjectId(projectIdParam)) {
    conditions.push({ projectId: projectIdParam })
  }

  const status = getAsString(req.query.status)
  if (status && status !== 'all') {
    if (status === 'STANDALONE') {
      conditions.push({ projectId: null })
    } else if (PROJECT_STATUSES.includes(status)) {
      const matchingProjects = await Project.find({ status, archivedAt: null })
        .select('_id')
        .lean()
      conditions.push({ projectId: { $in: matchingProjects.map((p) => p._id) } })
    } else {
      return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái lọc không hợp lệ')
    }
  }

  const regex = buildSearchRegex(search.value)
  if (regex) {
    const [matchingCustomers, matchingUsers] = await Promise.all([
      Customer.find({ fullName: regex }).select('_id').lean(),
      User.find({ $or: [{ displayName: regex }, { username: regex }] })
        .select('_id')
        .lean(),
    ])

    const projectOr = [{ projectName: regex }]
    if (matchingCustomers.length > 0) {
      projectOr.push({ customerId: { $in: matchingCustomers.map((c) => c._id) } })
    }

    const [matchingProjects, matchingLeadMembers] = await Promise.all([
      Project.find({ archivedAt: null, $or: projectOr }).select('_id').lean(),
      matchingUsers.length > 0
        ? WorkspaceMember.find({
            role: 'LEAD',
            userId: { $in: matchingUsers.map((u) => u._id) },
          })
            .select('workspaceId')
            .lean()
        : [],
    ])

    const orConditions = [{ name: regex }, { description: regex }]
    if (matchingProjects.length > 0) {
      orConditions.push({ projectId: { $in: matchingProjects.map((p) => p._id) } })
    }
    if (matchingLeadMembers.length > 0) {
      orConditions.push({ _id: { $in: matchingLeadMembers.map((m) => m.workspaceId) } })
    }
    conditions.push({ $or: orConditions })
  }

  const finalFilter = conditions.length > 1 ? { $and: conditions } : conditions[0]
  const listQuery = Workspace.find(finalFilter)
    .populate(linkedProjectPopulate)
    .sort({ createdAt: -1, _id: -1 })
  if (!paging.all) listQuery.skip(paging.skip).limit(paging.pageSize)

  const [workspaces, total] = await Promise.all([
    listQuery.lean(),
    Workspace.countDocuments(finalFilter),
  ])

  const workspaceIds = workspaces.map((workspace) => workspace._id)

  const [boards, memberRows] =
    workspaceIds.length > 0
      ? await Promise.all([
          Board.find({ workspaceId: { $in: workspaceIds } }),
          WorkspaceMember.find({ workspaceId: { $in: workspaceIds } })
            .populate('userId', 'displayName username isActive')
            .sort({ createdAt: 1 })
            .lean(),
        ])
      : [[], []]

  const boardByWorkspace = new Map(boards.map((board) => [String(board.workspaceId), board]))

  // Workspace chưa có bảng (dữ liệu cũ / tạo dở): tạo bảng mặc định (idempotent)
  const missing = workspaces.filter((workspace) => !boardByWorkspace.has(String(workspace._id)))
  const created = await Promise.all(
    missing.map((workspace) => ensureBoard(workspace._id, req.user._id))
  )
  created.forEach((board) => board && boardByWorkspace.set(String(board.workspaceId), board))

  const membersByWorkspace = new Map()
  for (const row of memberRows) {
    if (!row.userId || row.userId.isActive === false) continue
    const key = String(row.workspaceId)
    if (!membersByWorkspace.has(key)) membersByWorkspace.set(key, [])
    membersByWorkspace.get(key).push(row)
  }

  const isAdmin = hasPermission(req.user, 'workspace.access_all')

  const data = workspaces.map((workspace) => {
    const key = String(workspace._id)
    const board = boardByWorkspace.get(key)
    const members = membersByWorkspace.get(key) || []
    const mine = members.find((row) => sameId(row.userId._id, req.user._id))
    const myRole = isAdmin ? 'ADMIN' : mine?.role || null
    const leadRow = members.find((row) => row.role === 'LEAD')

    return {
      _id: workspace._id,
      boardId: board?._id ?? null,
      name: workspace.name,
      description: workspace.description || '',
      project: serializeLinkedProject(workspace.projectId),
      lead: leadRow
        ? {
            _id: leadRow.userId._id,
            displayName: leadRow.userId.displayName,
            username: leadRow.userId.username,
          }
        : null,
      memberCount: members.length,
      myRole,
      canManage: canManageWorkspace(req.user, myRole),
      columns: board ? serializeBoard(board).columns : [],
      createdAt: workspace.createdAt,
      updatedAt: board?.updatedAt ?? workspace.updatedAt,
    }
  })

  return okPaged(res, data, buildPaginationMeta(paging, total))
})

// GET /workspace/:id
const getWorkspace = handle(async (req, res) => {
  const { workspaceId, role } = req.workspaceAccess
  return respondWithMeta(req, res, workspaceId, role)
})

// POST /workspace   body: { name, description?, projectId?, leadId? }
// • Không có projectId: workspace độc lập
// • Có projectId: liên kết với dự án đó (người gọi phải quản lý dự án)
// • PM tạo workspace thì tự làm lead; admin tạo thì chọn leadId (PM) hoặc để trống
const createWorkspace = handle(async (req, res) => {
  const name = normalizeName(req.body?.name)
  if (!name || name.length > MAX_NAME_LENGTH) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      `Tên workspace phải từ 1 đến ${MAX_NAME_LENGTH} ký tự`
    )
  }
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : ''
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      `Mô tả tối đa ${MAX_DESCRIPTION_LENGTH} ký tự`
    )
  }

  let project = null
  if (req.body?.projectId) {
    const check = await assertLinkableProject(req.user, req.body.projectId)
    if (check.error) return fail(res, check.status, check.error)
    project = check.project
  }

  // Xác định lead
  let leadId = null
  if (hasPermission(req.user, 'project.lead')) {
    leadId = req.user._id
  } else if (req.body?.leadId) {
    if (!mongoose.isValidObjectId(req.body.leadId)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'leadId không hợp lệ')
    }
    const lead = await User.findOne({ _id: req.body.leadId, isActive: true, permissions: 'project.lead' }).select(
      '_id'
    )
    if (!lead) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Lead phải là tài khoản đang hoạt động và có quyền làm Lead')
    }
    leadId = lead._id
  } else if (project?.leadId) {
    // Admin tạo workspace cho dự án: mặc định lấy Kĩ thuật phụ trách dự án (nếu còn hoạt động)
    const lead = await User.findOne({ _id: project.leadId, isActive: true, permissions: 'project.lead' }).select(
      '_id'
    )
    leadId = lead?._id ?? null
  }

  let workspace
  try {
    workspace = await createWorkspaceWithLead({
      name,
      description,
      projectId: project?._id ?? null,
      leadId,
      createdBy: req.user._id,
    })
  } catch (error) {
    if (error?.code === 11000) {
      return fail(res, StatusCodes.CONFLICT, 'Dự án đã có workspace liên kết')
    }
    throw error
  }

  if (project) {
    await ensureProjectLeadMember(workspace._id, project.leadId, req.user._id)
    await pushProjectHistory(
      req,
      project._id,
      'Tạo workspace liên kết',
      `Tạo workspace "${name}" liên kết với dự án`
    )
  }
  await logWorkspaceAction(req, 'WORKSPACE_CREATE', workspace, `Tạo workspace "${name}"`, {
    workspaceId: workspace._id,
    projectId: project?._id ?? null,
    leadId,
  })

  const role = await resolveWorkspaceRole(req.user, workspace._id)
  return respondWithMeta(req, res, workspace._id, role, StatusCodes.CREATED)
})

// PATCH /workspace/:id   body: { name?, description? }
const updateWorkspace = handle(async (req, res) => {
  const { workspaceId, role } = req.workspaceAccess
  const workspace = await Workspace.findById(workspaceId)
  if (!workspace) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy workspace')

  const body = req.body || {}
  const changes = []

  if (Object.hasOwn(body, 'name')) {
    const name = normalizeName(body.name)
    if (!name || name.length > MAX_NAME_LENGTH) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        `Tên workspace phải từ 1 đến ${MAX_NAME_LENGTH} ký tự`
      )
    }
    if (name !== workspace.name) {
      changes.push(`Tên: ${workspace.name} → ${name}`)
      workspace.name = name
    }
  }

  if (Object.hasOwn(body, 'description')) {
    if (typeof body.description !== 'string') {
      return fail(res, StatusCodes.BAD_REQUEST, 'Mô tả không hợp lệ')
    }
    const description = body.description.trim()
    if (description.length > MAX_DESCRIPTION_LENGTH) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        `Mô tả tối đa ${MAX_DESCRIPTION_LENGTH} ký tự`
      )
    }
    if (description !== workspace.description) {
      changes.push('Cập nhật mô tả')
      workspace.description = description
    }
  }

  if (changes.length > 0) {
    await workspace.save()
    await logWorkspaceAction(
      req,
      'WORKSPACE_UPDATE',
      workspace,
      `Cập nhật workspace "${workspace.name}"`,
      { workspaceId: workspace._id, changes }
    )
    emitWorkspaceEvent(workspace._id, 'workspace:updated', {
      ...actorOf(req),
      summary: `đã cập nhật thông tin workspace "${workspace.name}"`,
    })
  }
  return respondWithMeta(req, res, workspace._id, role)
})

// DELETE /workspace/:id
// Xóa vĩnh viễn workspace cùng bảng/thẻ/thành viên (sổ cái KPI vẫn được giữ nguyên).
const deleteWorkspace = handle(async (req, res) => {
  const { workspaceId } = req.workspaceAccess
  const workspace = await Workspace.findById(workspaceId).lean()
  if (!workspace) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy workspace')

  const previousProjectId = workspace.projectId
  await mongoose.connection.transaction(async (session) => {
    await deleteWorkspaceCascade(workspace._id, session)
  })

  if (previousProjectId) {
    await pushProjectHistory(
      req,
      previousProjectId,
      'Xóa workspace liên kết',
      `Xóa workspace "${workspace.name}"`
    )
  }
  await logWorkspaceAction(
    req,
    'WORKSPACE_DELETE',
    workspace,
    `Xóa workspace "${workspace.name}"`,
    { workspaceId: workspace._id, projectId: previousProjectId }
  )
  await evictWorkspaceRoom(workspace._id, {
    ...actorOf(req),
    summary: `đã xóa workspace "${workspace.name}"`,
  }).catch(() => {})
  return ok(res, { _id: workspace._id })
})

// POST /workspace/bulk-delete (và alias /bulk-archive)   body: { ids: string[] }
const bulkDeleteWorkspaces = handle(async (req, res) => {
  const parsed = parseBulkIds(req.body?.ids)
  if (parsed.error) return fail(res, StatusCodes.BAD_REQUEST, parsed.error)

  const { validIds, invalidFailures } = partitionObjectIds(
    parsed.ids,
    'Không tìm thấy workspace'
  )
  const objectIds = validIds.map((id) => new mongoose.Types.ObjectId(id))

  const isAdmin = hasPermission(req.user, 'workspace.access_all')
  const [workspaces, memberships] =
    objectIds.length > 0
      ? await Promise.all([
          Workspace.find({ _id: { $in: objectIds }, archivedAt: null }).lean(),
          isAdmin
            ? []
            : WorkspaceMember.find({
                workspaceId: { $in: objectIds },
                userId: req.user._id,
              })
                .select('workspaceId role')
                .lean(),
        ])
      : [[], []]

  const workspaceMap = new Map(workspaces.map((w) => [String(w._id), w]))
  const roleMap = new Map(memberships.map((m) => [String(m.workspaceId), m.role]))

  const deletedIds = []
  const failed = [...invalidFailures]

  for (const id of validIds) {
    const workspace = workspaceMap.get(id)
    if (!workspace) {
      failed.push({ id, name: id, reason: 'Không tìm thấy workspace' })
      continue
    }

    const myRole = isAdmin ? 'ADMIN' : roleMap.get(id) || null
    if (!canManageWorkspace(req.user, myRole)) {
      failed.push({
        id,
        name: workspace.name,
        reason: `${workspace.name}: Bạn không có quyền xóa workspace này`,
      })
      continue
    }

    const previousProjectId = workspace.projectId
    try {
      await mongoose.connection.transaction(async (session) => {
        await deleteWorkspaceCascade(workspace._id, session)
      })
    } catch (err) {
      failed.push({
        id,
        name: workspace.name,
        reason: err?.message || `Không thể xóa workspace "${workspace.name}"`,
      })
      continue
    }

    if (previousProjectId) {
      await pushProjectHistory(
        req,
        previousProjectId,
        'Xóa workspace liên kết',
        `Xóa workspace "${workspace.name}"`
      )
    }
    await logWorkspaceAction(
      req,
      'WORKSPACE_DELETE',
      workspace,
      `Xóa workspace "${workspace.name}"`,
      { workspaceId: workspace._id, projectId: previousProjectId }
    )
    await evictWorkspaceRoom(workspace._id, {
      ...actorOf(req),
      summary: `đã xóa workspace "${workspace.name}"`,
    }).catch(() => {})
    deletedIds.push(id)
  }

  return respondBulkDelete(res, {
    deletedIds,
    failed,
    entityLabel: 'workspace',
  })
})

// PUT /workspace/:id/project   body: { projectId }
// Liên kết workspace với một dự án có sẵn (đổi sang dự án khác nếu đã liên kết)
const linkProject = handle(async (req, res) => {
  const { workspaceId, role } = req.workspaceAccess
  const check = await assertLinkableProject(req.user, req.body?.projectId, workspaceId)
  if (check.error) return fail(res, check.status, check.error)

  const workspace = await Workspace.findById(workspaceId)
  if (!workspace) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy workspace')

  if (sameId(workspace.projectId, check.project._id)) {
    await ensureProjectLeadMember(workspace._id, check.project.leadId, req.user._id)
    return respondWithMeta(req, res, workspaceId, role)
  }

  if (workspace.projectId) {
    const currentProject = await Project.findOne({ _id: workspace.projectId, archivedAt: null })
      .select('leadId')
      .lean()
    const canManageCurrent =
      !currentProject ||
      canManageProject(req.user, Boolean(currentProject.leadId) && sameId(currentProject.leadId, req.user._id))
    if (!canManageCurrent) {
      return fail(
        res,
        StatusCodes.FORBIDDEN,
        'Bạn không có quyền gỡ liên kết dự án hiện tại của workspace này'
      )
    }
  }

  const previousProjectId = workspace.projectId
  const now = new Date()
  closeWorkspaceProjectLink(workspace, now)
  openWorkspaceProjectLink(workspace, check.project._id, now)
  workspace.projectId = check.project._id
  try {
    await workspace.save()
  } catch (error) {
    if (error?.code === 11000) {
      return fail(res, StatusCodes.CONFLICT, 'Dự án đã có workspace liên kết')
    }
    throw error
  }

  await ensureProjectLeadMember(workspace._id, check.project.leadId, req.user._id)
  if (previousProjectId) {
    await pushProjectHistory(
      req,
      previousProjectId,
      'Gỡ liên kết workspace',
      `Workspace "${workspace.name}" không còn liên kết với dự án`
    )
  }
  await pushProjectHistory(
    req,
    check.project._id,
    'Liên kết workspace',
    `Liên kết với workspace "${workspace.name}"`
  )
  await logWorkspaceAction(
    req,
    'WORKSPACE_LINK_PROJECT',
    workspace,
    `Liên kết workspace "${workspace.name}" với dự án "${check.project.projectName}"`,
    { workspaceId: workspace._id, projectId: check.project._id, previousProjectId }
  )
  emitWorkspaceEvent(workspace._id, 'workspace:updated', {
    ...actorOf(req),
    summary: `đã liên kết dự án "${check.project.projectName}"`,
  })
  return respondWithMeta(req, res, workspaceId, role)
})

// DELETE /workspace/:id/project
// Gỡ liên kết: workspace trở thành độc lập, dữ liệu bảng giữ nguyên
const unlinkProject = handle(async (req, res) => {
  const { workspaceId, role } = req.workspaceAccess
  const workspace = await Workspace.findById(workspaceId)
  if (!workspace) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy workspace')

  if (workspace.projectId) {
    const currentProject = await Project.findOne({ _id: workspace.projectId, archivedAt: null })
      .select('leadId')
      .lean()
    const canManageCurrent =
      !currentProject ||
      canManageProject(req.user, Boolean(currentProject.leadId) && sameId(currentProject.leadId, req.user._id))
    if (!canManageCurrent) {
      return fail(
        res,
        StatusCodes.FORBIDDEN,
        'Bạn không có quyền gỡ liên kết dự án hiện tại của workspace này'
      )
    }
    const previousProjectId = workspace.projectId
    closeWorkspaceProjectLink(workspace, new Date())
    workspace.projectId = null
    await workspace.save()

    await pushProjectHistory(
      req,
      previousProjectId,
      'Gỡ liên kết workspace',
      `Workspace "${workspace.name}" không còn liên kết với dự án`
    )
    await logWorkspaceAction(
      req,
      'WORKSPACE_UNLINK_PROJECT',
      workspace,
      `Gỡ liên kết workspace "${workspace.name}" khỏi dự án`,
      { workspaceId: workspace._id, projectId: previousProjectId }
    )
    emitWorkspaceEvent(workspace._id, 'workspace:updated', {
      ...actorOf(req),
      summary: 'đã gỡ liên kết dự án khỏi workspace',
    })
  }
  return respondWithMeta(req, res, workspaceId, role)
})

export {
  listWorkspaces,
  getWorkspace,
  createWorkspace,
  updateWorkspace,
  deleteWorkspace,
  bulkDeleteWorkspaces,
  linkProject,
  unlinkProject,
}
