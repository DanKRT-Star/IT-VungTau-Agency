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
import { isAdminUser } from '#domain/financeRules.js'
import { findLockedKpiDate } from '#services/kpiLockService.js'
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
const syncColumnCompletion = (
  boardId,
  columnId,
  isDone,
  userId,
  session = null,
  now = new Date()
) =>
  isDone
    ? Card.updateMany(
        { boardId, columnId, completedAt: null },
        [
          {
            $set: {
              // Khôi phục mốc cũ nếu có; thẻ chưa từng hoàn thành lấy thời điểm hiện tại (không ghi lùi về $updatedAt cũ)
              completedAt: { $ifNull: ['$previousCompletion.completedAt', now] },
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
  const isDone = req.body?.isDone === true
  let updatedBoard = null
  let errorStatus = null
  let errorMessage = ''

  await mongoose.connection.transaction(async (session) => {
    errorStatus = null
    errorMessage = ''
    const freshBoard = await Board.findOneAndUpdate(
      { _id: board._id },
      { $inc: { __v: 1 } },
      { session, returnDocument: 'after' }
    )
    if (!freshBoard) {
      errorStatus = StatusCodes.NOT_FOUND
      errorMessage = 'Không tìm thấy bảng công việc'
      return
    }
    if (freshBoard.columns.length >= MAX_COLUMNS) {
      errorStatus = StatusCodes.BAD_REQUEST
      errorMessage = `Một bảng tối đa ${MAX_COLUMNS} cột`
      return
    }
    if (freshBoard.columns.some((column) => sameName(column.name, name))) {
      errorStatus = StatusCodes.CONFLICT
      errorMessage = 'Đã có cột trùng tên trong bảng'
      return
    }
    const maxOrder = Math.max(0, ...freshBoard.columns.map((column) => column.order))
    freshBoard.columns.push({ name, order: maxOrder + ORDER_STEP, isDone })
    await freshBoard.save({ session })
    updatedBoard = freshBoard
  })

  if (errorStatus) return fail(res, errorStatus, errorMessage)

  await logColumnAction(req, 'BOARD_COLUMN_CREATE', `Thêm cột "${name}" vào bảng công việc`, {
    name,
    isDone,
  })
  emitWorkspaceEvent(req.workspaceAccess.workspaceId, 'board:updated', {
    ...actorOf(req),
    board: serializeBoard(updatedBoard),
    cardsRefresh: false,
    summary: `đã thêm cột "${name}"`,
  })
  return respondWithBoard(res, updatedBoard, StatusCodes.CREATED)
})

// PATCH /workspace/:id/board/columns/:columnId   body: { name?, isDone? }
const updateColumn = handle(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.columnId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy cột')
  }
  const board = await loadBoard(req)
  const body = req.body || {}

  if (Object.hasOwn(body, 'name')) {
    const parsedName = normalizeName(body.name)
    if (!parsedName || parsedName.length > MAX_NAME_LENGTH) {
      return fail(res, StatusCodes.BAD_REQUEST, `Tên cột phải từ 1 đến ${MAX_NAME_LENGTH} ký tự`)
    }
  }
  if (Object.hasOwn(body, 'isDone') && typeof body.isDone !== 'boolean') {
    return fail(res, StatusCodes.BAD_REQUEST, 'Giá trị cột hoàn thành không hợp lệ')
  }

  const now = new Date()
  let updatedBoard = null
  let updatedColumnName = ''
  let changes = []
  let doneChanged = false
  let errorStatus = null
  let errorMessage = ''

  await mongoose.connection.transaction(async (session) => {
    const txChanges = []
    let txDoneChanged = false
    errorStatus = null
    errorMessage = ''

    const freshBoard = await Board.findOneAndUpdate(
      { _id: board._id },
      { $inc: { __v: 1 } },
      { session, returnDocument: 'after' }
    )
    const column = freshBoard?.columns.id(req.params.columnId)
    if (!column) {
      errorStatus = StatusCodes.NOT_FOUND
      errorMessage = 'Không tìm thấy cột'
      return
    }

    if (Object.hasOwn(body, 'name')) {
      const name = normalizeName(body.name)
      if (
        freshBoard.columns.some(
          (other) => String(other._id) !== String(column._id) && sameName(other.name, name)
        )
      ) {
        errorStatus = StatusCodes.CONFLICT
        errorMessage = 'Đã có cột trùng tên trong bảng'
        return
      }
      if (name !== column.name) {
        txChanges.push(`Tên: ${column.name} → ${name}`)
        column.name = name
      }
    }

    if (Object.hasOwn(body, 'isDone') && body.isDone !== column.isDone) {
      const doneCount = freshBoard.columns.filter((item) => item.isDone).length
      if (!body.isDone && column.isDone && doneCount <= 1) {
        errorStatus = StatusCodes.BAD_REQUEST
        errorMessage = 'Bảng phải có ít nhất một cột hoàn thành'
        return
      }
      if (!isAdminUser(req.user)) {
        const cardsInCol = await Card.find({ boardId: freshBoard._id, columnId: column._id })
          .setOptions({ withArchived: true })
          .select('completedAt previousCompletion.completedAt')
          .session(session)
          .lean()
        const dates = cardsInCol.flatMap((c) => [c.completedAt, c.previousCompletion?.completedAt])
        const lockedDate = await findLockedKpiDate(dates, { now, session })
        if (lockedDate) {
          errorStatus = StatusCodes.FORBIDDEN
          errorMessage =
            'Cột đang có thẻ đã tính KPI tháng trước hoặc tháng đã chốt, chỉ quản trị viên được đổi trạng thái hoàn thành của cột'
          return
        }
      }
      txChanges.push(
        `Cột hoàn thành: ${column.isDone ? 'có' : 'không'} → ${body.isDone ? 'có' : 'không'}`
      )
      column.isDone = body.isDone
      txDoneChanged = true
    }

    if (txChanges.length > 0) {
      await freshBoard.save({ session })
      if (txDoneChanged) {
        await syncColumnCompletion(
          freshBoard._id,
          column._id,
          column.isDone,
          req.user._id,
          session,
          now
        )
      }
    }
    updatedBoard = freshBoard
    updatedColumnName = column.name
    changes = txChanges
    doneChanged = txDoneChanged
  })

  if (errorStatus) return fail(res, errorStatus, errorMessage)

  if (changes.length > 0) {
    await logColumnAction(req, 'BOARD_COLUMN_UPDATE', `Cập nhật cột "${updatedColumnName}"`, {
      columnId: req.params.columnId,
      changes,
    })
    emitWorkspaceEvent(req.workspaceAccess.workspaceId, 'board:updated', {
      ...actorOf(req),
      board: serializeBoard(updatedBoard),
      cardsRefresh: doneChanged,
      summary: `đã cập nhật cột "${updatedColumnName}"`,
    })
  }
  return respondWithBoard(res, updatedBoard)
})

// PATCH /workspace/:id/board/columns/reorder   body: { columnIds: [...] } (đủ tất cả cột, theo thứ tự mới)
const reorderColumns = handle(async (req, res) => {
  const requested = req.body?.columnIds
  if (!Array.isArray(requested)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Danh sách cột không hợp lệ')
  }

  const board = await loadBoard(req)
  const nextIds = requested.map(String)
  let updatedBoard = null
  let errorStatus = null
  let errorMessage = ''

  await mongoose.connection.transaction(async (session) => {
    errorStatus = null
    errorMessage = ''
    const freshBoard = await Board.findOneAndUpdate(
      { _id: board._id },
      { $inc: { __v: 1 } },
      { session, returnDocument: 'after' }
    )
    const currentIds = (freshBoard?.columns || []).map((column) => String(column._id))
    const isValid =
      nextIds.length === currentIds.length &&
      new Set(nextIds).size === nextIds.length &&
      nextIds.every((id) => currentIds.includes(id))
    if (!isValid) {
      errorStatus = StatusCodes.BAD_REQUEST
      errorMessage = 'Danh sách cột phải gồm đủ các cột hiện có'
      return
    }
    nextIds.forEach((id, index) => {
      freshBoard.columns.id(id).order = (index + 1) * ORDER_STEP
    })
    await freshBoard.save({ session })
    updatedBoard = freshBoard
  })

  if (errorStatus) return fail(res, errorStatus, errorMessage)

  await logColumnAction(req, 'BOARD_COLUMN_REORDER', 'Sắp xếp lại thứ tự các cột', {
    columnIds: nextIds,
  })
  emitWorkspaceEvent(req.workspaceAccess.workspaceId, 'board:updated', {
    ...actorOf(req),
    board: serializeBoard(updatedBoard),
    cardsRefresh: false,
    summary: 'đã sắp xếp lại các cột',
  })
  return respondWithBoard(res, updatedBoard)
})

// DELETE /workspace/:id/board/columns/:columnId
const deleteColumn = handle(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.columnId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy cột')
  }
  const board = await loadBoard(req)
  let updatedBoard = null
  let removedName = ''
  let removedId = null
  let errorStatus = null
  let errorMessage = ''

  await mongoose.connection.transaction(async (session) => {
    errorStatus = null
    errorMessage = ''
    const freshBoard = await Board.findOneAndUpdate(
      { _id: board._id },
      { $inc: { __v: 1 } },
      { session, returnDocument: 'after' }
    )
    const freshColumn = freshBoard?.columns.id(req.params.columnId)
    if (!freshColumn) {
      errorStatus = StatusCodes.NOT_FOUND
      errorMessage = 'Không tìm thấy cột'
      return
    }
    if (freshBoard.columns.length <= 1) {
      errorStatus = StatusCodes.BAD_REQUEST
      errorMessage = 'Bảng phải có ít nhất một cột'
      return
    }
    if (freshColumn.isDone && freshBoard.columns.filter((item) => item.isDone).length <= 1) {
      errorStatus = StatusCodes.BAD_REQUEST
      errorMessage = 'Bảng phải có ít nhất một cột hoàn thành'
      return
    }
    if (await Card.exists({ boardId: freshBoard._id, columnId: freshColumn._id }).session(session)) {
      errorStatus = StatusCodes.CONFLICT
      errorMessage = 'Cột đang có thẻ công việc, hãy chuyển thẻ sang cột khác trước khi xóa'
      return
    }
    removedName = freshColumn.name
    removedId = freshColumn._id
    freshBoard.columns.pull(removedId)
    await freshBoard.save({ session })
    updatedBoard = freshBoard
  })

  if (errorStatus) return fail(res, errorStatus, errorMessage)

  await logColumnAction(req, 'BOARD_COLUMN_DELETE', `Xóa cột "${removedName}"`, {
    columnId: removedId,
    name: removedName,
  })
  emitWorkspaceEvent(req.workspaceAccess.workspaceId, 'board:updated', {
    ...actorOf(req),
    board: serializeBoard(updatedBoard),
    cardsRefresh: false,
    summary: `đã xóa cột "${removedName}"`,
  })
  return respondWithBoard(res, updatedBoard)
})

export { getBoard, createColumn, updateColumn, reorderColumns, deleteColumn }
