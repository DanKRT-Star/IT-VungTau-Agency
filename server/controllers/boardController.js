import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Workspace from '#models/Workspace.js'
import Board from '#models/Board.js'
import Card from '#models/Card.js'
import { fail, ok } from '#utils/response.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { MAX_COLUMNS, ORDER_STEP, ensureBoard, serializeBoard } from '#domain/board.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { loadWorkspaceMeta } from '#services/workspaceService.js'
import { emitWorkspaceEvent } from '#modules/realtime/socketHub.js'

const actorOf = (req) => ({
  actorId: req.user?._id ? String(req.user._id) : null,
  actorName: req.user?.displayName || req.user?.username || 'Thành viên',
})

const MAX_NAME_LENGTH = 50

const normalizeName = (value) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''

const sameName = (a, b) => a.toLowerCase() === b.toLowerCase()

const loadBoard = (req) => ensureBoard(req.workspaceAccess.workspaceId, req.user?._id)

const respondWithBoard = (res, board, status = StatusCodes.OK) =>
  ok(res, serializeBoard(board), status)

const logColumnAction = async (req, action, summary, details) => {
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

// Đổi cờ "cột hoàn thành" thì đồng bộ mốc hoàn thành (KPI) của các thẻ đang nằm trong cột
const syncColumnCompletion = (boardId, columnId, isDone, userId, session = null) =>
  isDone
    ? Card.updateMany(
        { boardId, columnId, completedAt: null },
        [
          {
            $set: {
              // Khôi phục mốc cũ; thẻ chưa từng có mốc thì lấy lần cập nhật cuối, không dồn vào hôm nay
              completedAt: { $ifNull: ['$previousCompletion.completedAt', '$updatedAt'] },
              completedBy: { $ifNull: ['$previousCompletion.completedBy', userId] },
              completedAssignees: {
                $ifNull: ['$previousCompletion.completedAssignees', '$assignees'],
              },
              previousCompletion: null,
            },
          },
        ],
        { updatePipeline: true, timestamps: false, ...(session ? { session } : {}) }
      )
    : Card.updateMany(
        { boardId, columnId, completedAt: { $ne: null } },
        [
          {
            $set: {
              previousCompletion: {
                completedAt: '$completedAt',
                completedBy: '$completedBy',
                completedAssignees: '$completedAssignees',
              },
            },
          },
          { $set: { completedAt: null, completedBy: null, completedAssignees: [] } },
        ],
        { updatePipeline: true, timestamps: false, ...(session ? { session } : {}) }
      )

// Gói handler: bắt lỗi chung và lỗi ghi đồng thời (VersionError) khi hai người sửa bảng cùng lúc
const handle = (fn) =>
  asyncHandler(fn, { conflictMessage: 'Bảng vừa được người khác thay đổi, vui lòng tải lại trang' })

// GET /workspace/:id/board
const getBoard = handle(async (req, res) => {
  const { workspaceId, role } = req.workspaceAccess
  const board = await loadBoard(req)

  // Thông tin workspace + dự án liên kết (nếu có) + quyền của người xem,
  // để trang bảng không cần tải cả danh sách workspace
  const { members, ...workspace } = await loadWorkspaceMeta(workspaceId, req.user, role)

  return ok(res, { ...serializeBoard(board), members, workspace })
})

// POST /workspace/:id/board/columns   body: { name, isDone? }
const createColumn = handle(async (req, res) => {
  const name = normalizeName(req.body?.name)
  if (!name || name.length > MAX_NAME_LENGTH) {
    return fail(res, StatusCodes.BAD_REQUEST, `Tên cột phải từ 1 đến ${MAX_NAME_LENGTH} ký tự`)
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
  emitWorkspaceEvent(req.workspaceAccess.workspaceId, 'board:updated', {
    ...actorOf(req),
    board: serializeBoard(board),
    cardsRefresh: false,
    summary: `đã thêm cột "${name}"`,
  })
  return respondWithBoard(res, board, StatusCodes.CREATED)
})

// PATCH /workspace/:id/board/columns/:columnId   body: { name?, isDone? }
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
      return fail(res, StatusCodes.BAD_REQUEST, `Tên cột phải từ 1 đến ${MAX_NAME_LENGTH} ký tự`)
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
      changes.push(
        `Cột hoàn thành: ${column.isDone ? 'có' : 'không'} → ${body.isDone ? 'có' : 'không'}`
      )
      column.isDone = body.isDone
      doneChanged = true
    }
  }

  if (changes.length > 0) {
    await mongoose.connection.transaction(async (session) => {
      await board.save({ session })
      if (doneChanged) {
        await syncColumnCompletion(board._id, column._id, column.isDone, req.user._id, session)
      }
    })
    await logColumnAction(req, 'BOARD_COLUMN_UPDATE', `Cập nhật cột "${column.name}"`, {
      columnId: column._id,
      changes,
    })
    emitWorkspaceEvent(req.workspaceAccess.workspaceId, 'board:updated', {
      ...actorOf(req),
      board: serializeBoard(board),
      cardsRefresh: doneChanged,
      summary: `đã cập nhật cột "${column.name}"`,
    })
  }
  return respondWithBoard(res, board)
})

// PATCH /workspace/:id/board/columns/reorder   body: { columnIds: [...] } (đủ tất cả cột, theo thứ tự mới)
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
  emitWorkspaceEvent(req.workspaceAccess.workspaceId, 'board:updated', {
    ...actorOf(req),
    board: serializeBoard(board),
    cardsRefresh: false,
    summary: 'đã sắp xếp lại các cột',
  })
  return respondWithBoard(res, board)
})

// DELETE /workspace/:id/board/columns/:columnId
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

  let blockedByCards = false
  const removedName = column.name
  const removedId = column._id
  await mongoose.connection.transaction(async (session) => {
    const freshBoard = await Board.findOneAndUpdate(
      { _id: board._id },
      { $inc: { __v: 1 } },
      { session, returnDocument: 'after' }
    )
    if (await Card.exists({ boardId: board._id, columnId: removedId }).session(session)) {
      blockedByCards = true
      return
    }
    freshBoard.columns.pull(removedId)
    await freshBoard.save({ session })
    board.columns = freshBoard.columns
  })
  if (blockedByCards) {
    return fail(
      res,
      StatusCodes.CONFLICT,
      'Cột đang có thẻ công việc, hãy chuyển thẻ sang cột khác trước khi xóa'
    )
  }

  await logColumnAction(req, 'BOARD_COLUMN_DELETE', `Xóa cột "${removedName}"`, {
    columnId: removedId,
    name: removedName,
  })
  emitWorkspaceEvent(req.workspaceAccess.workspaceId, 'board:updated', {
    ...actorOf(req),
    board: serializeBoard(board),
    cardsRefresh: false,
    summary: `đã xóa cột "${removedName}"`,
  })
  return respondWithBoard(res, board)
})

export { getBoard, createColumn, updateColumn, reorderColumns, deleteColumn }
