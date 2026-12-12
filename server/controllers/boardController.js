import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Project from '#models/Project.js'
import ProjectMember from '#models/ProjectMember.js'
import Card from '#models/Card.js'
import { fail } from '#utils/response.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { MAX_COLUMNS, ORDER_STEP, ensureBoard, serializeBoard } from '#utils/board.js'


const MAX_NAME_LENGTH = 50

const normalizeName = (value) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''

const sameName = (a, b) => a.toLowerCase() === b.toLowerCase()

const loadBoard = (req) => ensureBoard(req.projectAccess.projectId, req.user?._id)

const respondWithBoard = (res, board, status = StatusCodes.OK) =>
  res.status(status).json({ success: true, data: serializeBoard(board) })

const logColumnAction = async (req, action, summary, details) => {
  const project = await Project.findById(req.projectAccess.projectId)
    .select('projectName')
    .lean()
  await recordAuditLog({
    req,
    action,
    targetType: 'Project',
    targetId: req.projectAccess.projectId,
    targetName: project?.projectName || '',
    summary,
    details,
  })
}

// Đổi cờ "cột hoàn thành" thì đồng bộ mốc hoàn thành (KPI) của các thẻ đang nằm trong cột
const syncColumnCompletion = (boardId, columnId, isDone, userId) =>
  isDone
    ? Card.updateMany({ boardId, columnId, completedAt: null }, [
        { $set: { completedAt: '$$NOW', completedBy: userId, completedAssignees: '$assignees' } },
      ])
    : Card.updateMany(
        { boardId, columnId },
        { $set: { completedAt: null, completedBy: null, completedAssignees: [] } }
      )

// Gói handler: bắt lỗi chung và lỗi ghi đồng thời (VersionError) khi hai người sửa bảng cùng lúc
const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res)
  } catch (error) {
    if (error?.name === 'VersionError') {
      return fail(
        res,
        StatusCodes.CONFLICT,
        'Bảng vừa được người khác thay đổi, vui lòng tải lại trang'
      )
    }
    next(error)
  }
}

// GET /projects/:id/board
const getBoard = handle(async (req, res) => {
  const board = await loadBoard(req)
  const memberRows = await ProjectMember.find({ projectId: req.projectAccess.projectId })
    .populate('userId', 'displayName username role isActive')
    .sort({ createdAt: 1 })
    .lean()

  const project = await Project.findById(req.projectAccess.projectId)
    .select('projectName status deadline customerId leadId')
    .populate('customerId', 'fullName')
    .populate('leadId', 'displayName username role isActive')
    .lean()

  const members = []
  if (project?.leadId && project.leadId.isActive !== false) {
    members.push({
      userId: String(project.leadId._id),
      displayName: project.leadId.displayName,
      username: project.leadId.username,
      projectRole: 'LEAD',
    })
  }
  for (const row of memberRows) {
    if (!row.userId || row.userId.isActive === false) continue
    const uid = String(row.userId._id)
    if (members.some((m) => m.userId === uid)) continue
    members.push({
      userId: uid,
      displayName: row.userId.displayName,
      username: row.userId.username,
      projectRole: row.role === 'VIEWER' ? 'VIEWER' : 'MEMBER',
    })
  }

  // Thông tin dự án + quyền của người xem, để trang bảng không cần tải cả workspace
  const role = req.projectAccess.role
  const leadId = project?.leadId ? String(project.leadId._id) : null
  const myRow = memberRows.find((row) => String(row.userId?._id) === String(req.user._id))
  const projectMeta = {
    projectName: project?.projectName || '',
    projectStatus: project?.status,
    deadline: project?.deadline ?? null,
    customerName: project?.customerId?.fullName || '',
    lead: project?.leadId
      ? {
          _id: project.leadId._id,
          displayName: project.leadId.displayName,
          username: project.leadId.username,
        }
      : null,
    memberCount:
      memberRows.filter((row) => String(row.userId?._id) !== leadId).length + (leadId ? 1 : 0),
    myRole: role === 'MEMBER' ? myRow?.role || 'MEMBER' : role,
    // Khớp boardRoutes: authorizeRole('admin', 'pm') + (admin hoặc lead của dự án)
    canManage: role === 'ADMIN' || (role === 'LEAD' && req.user.role === 'pm'),
  }

  return res.status(StatusCodes.OK).json({
    success: true,
    data: {
      ...serializeBoard(board),
      members,
      project: projectMeta,
    },
  })
})

// POST /projects/:id/board/columns   body: { name, isDone? }
const createColumn = handle(async (req, res) => {
  const name = normalizeName(req.body?.name)
  if (!name || name.length > MAX_NAME_LENGTH) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      `Tên cột phải từ 1 đến ${MAX_NAME_LENGTH} ký tự`
    )
  }

  const board = await loadBoard(req)
  if (board.columns.length >= MAX_COLUMNS) {
    return fail(res, StatusCodes.BAD_REQUEST, `Một bảng tối đa ${MAX_COLUMNS} cột`)
  }
  if (board.columns.some((column) => sameName(column.name, name))) {
    return fail(res, StatusCodes.CONFLICT, 'Đã có cột trùng tên trong bảng')
  }

  const maxOrder = Math.max(0, ...board.columns.map((column) => column.order))
  const isDone = req.body?.isDone === true
  board.columns.push({ name, order: maxOrder + ORDER_STEP, isDone })
  await board.save()

  await logColumnAction(req, 'BOARD_COLUMN_CREATE', `Thêm cột "${name}" vào bảng công việc`, {
    name,
    isDone,
  })
  return respondWithBoard(res, board, StatusCodes.CREATED)
})

// PATCH /projects/:id/board/columns/:columnId   body: { name?, isDone? }
const updateColumn = handle(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.columnId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy cột')
  }
  const board = await loadBoard(req)
  const column = board.columns.id(req.params.columnId)
  if (!column) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy cột')

  const body = req.body || {}
  const changes = []
  let doneChanged = false

  if (Object.hasOwn(body, 'name')) {
    const name = normalizeName(body.name)
    if (!name || name.length > MAX_NAME_LENGTH) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        `Tên cột phải từ 1 đến ${MAX_NAME_LENGTH} ký tự`
      )
    }
    if (
      board.columns.some(
        (other) => String(other._id) !== String(column._id) && sameName(other.name, name)
      )
    ) {
      return fail(res, StatusCodes.CONFLICT, 'Đã có cột trùng tên trong bảng')
    }
    if (name !== column.name) {
      changes.push(`Tên: ${column.name} → ${name}`)
      column.name = name
    }
  }

  if (Object.hasOwn(body, 'isDone')) {
    if (typeof body.isDone !== 'boolean') {
      return fail(res, StatusCodes.BAD_REQUEST, 'Giá trị cột hoàn thành không hợp lệ')
    }
    if (body.isDone !== column.isDone) {
      const doneCount = board.columns.filter((item) => item.isDone).length
      if (!body.isDone && column.isDone && doneCount <= 1) {
        return fail(res, StatusCodes.BAD_REQUEST, 'Bảng phải có ít nhất một cột hoàn thành')
      }
      changes.push(`Cột hoàn thành: ${column.isDone ? 'có' : 'không'} → ${body.isDone ? 'có' : 'không'}`)
      column.isDone = body.isDone
      doneChanged = true
    }
  }

  if (changes.length > 0) {
    await board.save()
    if (doneChanged) {
      await syncColumnCompletion(board._id, column._id, column.isDone, req.user._id)
    }
    await logColumnAction(req, 'BOARD_COLUMN_UPDATE', `Cập nhật cột "${column.name}"`, {
      columnId: column._id,
      changes,
    })
  }
  return respondWithBoard(res, board)
})

// PATCH /projects/:id/board/columns/reorder   body: { columnIds: [...] } (đủ tất cả cột, theo thứ tự mới)
const reorderColumns = handle(async (req, res) => {
  const requested = req.body?.columnIds
  if (!Array.isArray(requested)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Danh sách cột không hợp lệ')
  }

  const board = await loadBoard(req)
  const currentIds = board.columns.map((column) => String(column._id))
  const nextIds = requested.map(String)
  const isValid =
    nextIds.length === currentIds.length &&
    new Set(nextIds).size === nextIds.length &&
    nextIds.every((id) => currentIds.includes(id))
  if (!isValid) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Danh sách cột phải gồm đủ các cột hiện có')
  }

  nextIds.forEach((id, index) => {
    board.columns.id(id).order = (index + 1) * ORDER_STEP
  })
  await board.save()

  await logColumnAction(req, 'BOARD_COLUMN_REORDER', 'Sắp xếp lại thứ tự các cột', {
    columnIds: nextIds,
  })
  return respondWithBoard(res, board)
})

// DELETE /projects/:id/board/columns/:columnId
const deleteColumn = handle(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.columnId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy cột')
  }
  const board = await loadBoard(req)
  const column = board.columns.id(req.params.columnId)
  if (!column) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy cột')

  if (board.columns.length <= 1) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Bảng phải có ít nhất một cột')
  }
  if (column.isDone && board.columns.filter((item) => item.isDone).length <= 1) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Bảng phải có ít nhất một cột hoàn thành')
  }

  // Cột đang có thẻ thì không được xóa
  if (await Card.exists({ boardId: board._id, columnId: column._id })) {
    return fail(
      res,
      StatusCodes.CONFLICT,
      'Cột đang có thẻ công việc, hãy chuyển thẻ sang cột khác trước khi xóa'
    )
  }
  const removedName = column.name
  const removedId = column._id
  board.columns.pull(removedId)
  await board.save()

  await logColumnAction(req, 'BOARD_COLUMN_DELETE', `Xóa cột "${removedName}"`, {
    columnId: removedId,
    name: removedName,
  })
  return respondWithBoard(res, board)
})

export { getBoard, createColumn, updateColumn, reorderColumns, deleteColumn }