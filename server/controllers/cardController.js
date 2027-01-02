import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Workspace from '#models/Workspace.js'
import WorkspaceMember from '#models/WorkspaceMember.js'
import Board from '#models/Board.js'
import Card from '#models/Card.js'
import CardComment from '#models/CardComment.js'
import { fail, ok, send } from '#utils/response.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { parseDeadline } from '#utils/time.js'
import { ORDER_STEP, ensureBoard } from '#domain/board.js'
import { serializeCard, serializeComment } from '#domain/card.js'
import { sanitizeDescription } from '#utils/richText.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { isManagerRole } from '#domain/workspaceAccess.js'
import { isAdminUser } from '#domain/financeRules.js'
import { isDateInLockedKpiMonth } from '#services/kpiLockService.js'
import { sameId } from '#utils/ids.js'
import { emitWorkspaceEvent } from '#modules/realtime/socketHub.js'
import { notifyUsers } from '#modules/notification/notificationService.js'

const actorOf = (req) => ({
  actorId: req.user?._id ? String(req.user._id) : null,
  actorName: req.user?.displayName || req.user?.username || 'Thành viên',
})

const emitCardSnapshot = async (req, workspaceId, cardId, event, summary) => {
  const [card, commentCount] = await Promise.all([
    loadPopulatedCard(cardId, workspaceId),
    CardComment.countDocuments({ cardId, workspaceId }),
  ])
  if (!card) return null
  const serialized = serializeCard(card, commentCount)
  emitWorkspaceEvent(workspaceId, event, {
    ...actorOf(req),
    card: serialized,
    summary,
  })
  return serialized
}

const MAX_TITLE_LENGTH = 200
// Tính cả thẻ HTML định dạng, nên lớn hơn giới hạn văn bản thuần trước đây (20000)
const MAX_DESCRIPTION_LENGTH = 50000
const MAX_TASK_LENGTH = 200
const MAX_COMMENT_LENGTH = 5000

const USER_SELECT = 'displayName username role'

const normalizeLine = (value) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''

const MAX_ESTIMATE = 1000

// Ước lượng (giờ): null / '' = chưa ước lượng; ngược lại phải là số từ 0 đến MAX_ESTIMATE
const parseEstimate = (value) => {
  if (value === null || value === undefined || value === '') return { value: null }
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0 || number > MAX_ESTIMATE) return { error: true }
  return { value: Math.round(number * 100) / 100 }
}

const handle = (fn) =>
  asyncHandler(fn, {
    conflictMessage: 'Dữ liệu thẻ vừa được người khác cập nhật, vui lòng tải lại',
  })

const populateCard = (query) =>
  query
    .populate('assignees', USER_SELECT)
    .populate('tasks.assigneeId', USER_SELECT)
    .populate('tasks.createdBy', USER_SELECT)
    .populate('createdBy', USER_SELECT)

const loadPopulatedCard = (cardId, workspaceId) =>
  populateCard(Card.findOne({ _id: cardId, workspaceId }))

const respondWithCard = async (res, cardId, workspaceId, status = StatusCodes.OK) => {
  const [card, commentCount] = await Promise.all([
    loadPopulatedCard(cardId, workspaceId),
    CardComment.countDocuments({ cardId, workspaceId }),
  ])
  if (!card) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')
  return ok(res, serializeCard(card, commentCount), status)
}

const logCardAction = async (req, action, summary, details) => {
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

// Tập userId được phép gán vào thẻ / task: Lead + thành viên MEMBER đang hoạt động.
// VIEWER (chỉ xem) và tài khoản bị khóa không được gán, nên cũng không thể thao tác trong thẻ.
const getWorkspaceUserIds = async (workspaceId, session = null) => {
  const query = WorkspaceMember.find({ workspaceId, role: { $ne: 'VIEWER' } })
    .select('userId')
    .populate('userId', 'isActive')
  if (session) query.session(session)
  const members = await query.lean()
  const ids = new Set()
  for (const member of members) {
    if (member.userId && member.userId.isActive !== false) ids.add(String(member.userId._id))
  }
  return ids
}

// Kiểm tra quyền thao tác bên trong thẻ: Admin, Lead (PM), hoặc thành viên được assign vào thẻ
const canInteractWithCard = (req, card) => {
  const role = req.workspaceAccess.role
  if (role === 'VIEWER') return false
  if (role === 'ADMIN' || role === 'LEAD') return true
  return (card.assignees || []).some((id) => sameId(id, req.user._id))
}

// Thành viên bị đặt ở vai trò chỉ xem (VIEWER) không được tạo / di chuyển thẻ
const isViewerMember = (req) => req.workspaceAccess.role === 'VIEWER'

const cardHasAssignee = (card, userId) => (card.assignees || []).some((id) => sameId(id, userId))

// GET /workspace/:id/board/cards
// Lấy toàn bộ thẻ của bảng (dùng cho BoardDetailPage)
const listBoardCards = handle(async (req, res) => {
  const workspaceId = req.workspaceAccess.workspaceId
  const board = await ensureBoard(workspaceId, req.user?._id)

  const cards = await populateCard(
    Card.find({ workspaceId, boardId: board._id }).sort({ columnId: 1, order: 1, createdAt: 1 })
  )

  const cardIds = cards.map((c) => c._id)
  const commentAgg =
    cardIds.length > 0
      ? await CardComment.aggregate([
          { $match: { cardId: { $in: cardIds } } },
          { $group: { _id: '$cardId', count: { $sum: 1 } } },
        ])
      : []

  const commentMap = new Map(commentAgg.map((row) => [String(row._id), row.count]))

  const data = cards.map((card) => serializeCard(card, commentMap.get(String(card._id)) || 0))

  return ok(res, data)
})

// GET /workspace/:id/board/cards/:cardId
// Lấy chi tiết thẻ + danh sách comment (dùng khi mở Modal 2 cột)
const getCardDetail = handle(async (req, res) => {
  const { cardId } = req.params
  if (!mongoose.isValidObjectId(cardId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')
  }

  const workspaceId = req.workspaceAccess.workspaceId
  const card = await loadPopulatedCard(cardId, workspaceId)
  if (!card) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')

  const comments = await CardComment.find({ workspaceId, cardId: card._id })
    .populate('authorId', USER_SELECT)
    .sort({ createdAt: 1 })

  return send(res, {
    data: {
      card: serializeCard(card, comments.length),
      comments: comments.map(serializeComment),
    },
  })
})

// POST /workspace/:id/board/cards
// Quyền: ADMIN, LEAD (PM) hoặc thành viên workspace (trừ người chỉ xem)
// • ADMIN / LEAD: chọn người được gán, nhập ước lượng, tạo ở bất kỳ cột nào
// • Thành viên (dev): thẻ tự gán cho chính người tạo, không nhập ước lượng, không tạo ở cột hoàn thành
// Body: { columnId, title, description?, deadline?, estimate?, assignees? }
const createCard = handle(async (req, res) => {
  const workspaceId = req.workspaceAccess.workspaceId
  const { columnId } = req.body || {}
  const isManager = isManagerRole(req.workspaceAccess.role)
  if (!isManager && isViewerMember(req)) {
    return fail(res, StatusCodes.FORBIDDEN, 'Người chỉ xem không được tạo thẻ')
  }

  if (!mongoose.isValidObjectId(columnId)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Cột không hợp lệ')
  }

  const title = normalizeLine(req.body?.title)
  if (!title || title.length > MAX_TITLE_LENGTH) {
    return fail(res, StatusCodes.BAD_REQUEST, `Tên thẻ phải từ 1 đến ${MAX_TITLE_LENGTH} ký tự`)
  }

  const description =
    typeof req.body?.description === 'string' ? sanitizeDescription(req.body.description) : ''
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      `Mô tả quá dài (tối đa ${MAX_DESCRIPTION_LENGTH} ký tự, tính cả định dạng)`
    )
  }

  const parsedDeadline = parseDeadline(req.body?.deadline)
  if (parsedDeadline.error) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Deadline không hợp lệ')
  }
  const deadline = parsedDeadline.value

  // Ước lượng do PM / admin nhập; thành viên tạo thẻ thì bỏ qua
  const estimate = isManager ? parseEstimate(req.body?.estimate) : { value: null }
  if (estimate.error) {
    return fail(res, StatusCodes.BAD_REQUEST, `Ước lượng phải là số từ 0 đến ${MAX_ESTIMATE} giờ`)
  }

  // Thành viên tạo thẻ -> tự gán cho chính mình, không chọn được người khác
  let assignees = isManager ? [] : [String(req.user._id)]
  if (isManager && Object.hasOwn(req.body || {}, 'assignees')) {
    if (!Array.isArray(req.body.assignees)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Danh sách thành viên không hợp lệ')
    }
    assignees = [...new Set(req.body.assignees.map(String))]
    if (assignees.some((id) => !mongoose.isValidObjectId(id))) {
      return fail(res, StatusCodes.BAD_REQUEST, 'ID thành viên không hợp lệ')
    }
  }

  const board = await ensureBoard(workspaceId, req.user?._id)
  let card
  let column
  await mongoose.connection.transaction(async (session) => {
    // Khóa Workspace khi gán thành viên để tuần tự hóa với removeMember / hạ cấp VIEWER
    if (isManager && assignees.length > 0) {
      await Workspace.updateOne({ _id: workspaceId }, { $inc: { __v: 1 } }, { session })
      const allowedUserIds = await getWorkspaceUserIds(workspaceId, session)
      if (assignees.some((id) => !allowedUserIds.has(id))) {
        throw Object.assign(
          new Error(
            'Chỉ được gán thành viên đang hoạt động của workspace (không gồm người chỉ xem)'
          ),
          { statusCode: StatusCodes.BAD_REQUEST }
        )
      }
    }
    await Board.findOneAndUpdate({ _id: board._id }, { $inc: { __v: 1 } }, { session })
    const freshBoard = await Board.findById(board._id).session(session)
    column = freshBoard?.columns.id(columnId)
    if (!column) {
      throw Object.assign(new Error('Không tìm thấy cột'), { statusCode: StatusCodes.NOT_FOUND })
    }
    if (!isManager && column.isDone) {
      throw Object.assign(
        new Error('Chỉ PM hoặc quản trị viên mới được tạo thẻ ở cột hoàn thành'),
        { statusCode: StatusCodes.FORBIDDEN }
      )
    }

    const lastCard = await Card.findOne({ boardId: board._id, columnId: column._id, archivedAt: null })
      .sort({ order: -1 })
      .select('order')
      .session(session)
      .lean()

    const order = (lastCard?.order || 0) + ORDER_STEP

    const [created] = await Card.create(
      [
        {
          workspaceId,
          boardId: board._id,
          columnId: column._id,
          title,
          description,
          deadline,
          estimate: estimate.value,
          order,
          assignees,
          tasks: [],
          // Tạo thẳng vào cột hoàn thành thì tính là xong ngay
          ...(column.isDone
            ? { completedAt: new Date(), completedBy: req.user._id, completedAssignees: assignees }
            : {}),
          createdBy: req.user._id,
        },
      ],
      { session }
    )
    card = created
  })

  await logCardAction(req, 'BOARD_CARD_CREATE', `Tạo thẻ "${title}" ở cột "${column.name}"`, {
    cardId: card._id,
    columnId: column._id,
    title,
  })

  const serialized = await emitCardSnapshot(
    req,
    workspaceId,
    card._id,
    'card:created',
    `đã tạo thẻ "${title}"`
  )
  if (assignees.length > 0) {
    await notifyUsers(
      assignees,
      {
        type: 'WORKSPACE_CARD',
        title: `${actorOf(req).actorName} đã giao thẻ mới`,
        body: title,
        link: `/workspace/${workspaceId}`,
      },
      { excludeUserId: req.user._id }
    )
  }
  return serialized ? ok(res, serialized, StatusCodes.CREATED) : respondWithCard(res, card._id, workspaceId, StatusCodes.CREATED)
})

// PATCH /workspace/:id/board/cards/:cardId
// Quyền: ADMIN hoặc LEAD (PM)
// Body: { title?, description?, deadline?, estimate?, assignees? }
const updateCard = handle(async (req, res) => {
  const { cardId } = req.params
  if (!mongoose.isValidObjectId(cardId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')
  }

  const workspaceId = req.workspaceAccess.workspaceId
  const card = await Card.findOne({ _id: cardId, workspaceId })
  if (!card) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')

  const body = req.body || {}
  const changes = []
  // Thẻ đã hoàn thành (hoặc bị tạm gỡ khỏi cột done nhưng còn previousCompletion): đổi ước lượng / deadline sẽ làm đổi KPI quá khứ
  const locked =
    Boolean(card.completedAt || card.previousCompletion?.completedAt) &&
    !isAdminUser(req.user)
  const lockedMessage = 'Thẻ đã hoàn thành, chỉ quản trị viên được đổi deadline và ước lượng'

  if (Object.hasOwn(body, 'title')) {
    const title = normalizeLine(body.title)
    if (!title || title.length > MAX_TITLE_LENGTH) {
      return fail(res, StatusCodes.BAD_REQUEST, `Tên thẻ phải từ 1 đến ${MAX_TITLE_LENGTH} ký tự`)
    }
    if (title !== card.title) {
      changes.push(`Tên: ${card.title} → ${title}`)
      card.title = title
    }
  }

  if (Object.hasOwn(body, 'description')) {
    if (typeof body.description !== 'string') {
      return fail(res, StatusCodes.BAD_REQUEST, 'Mô tả không hợp lệ')
    }
    const description = sanitizeDescription(body.description)
    if (description.length > MAX_DESCRIPTION_LENGTH) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        `Mô tả quá dài (tối đa ${MAX_DESCRIPTION_LENGTH} ký tự, tính cả định dạng)`
      )
    }
    if (description !== card.description) {
      changes.push('Cập nhật mô tả')
      card.description = description
    }
  }

  if (Object.hasOwn(body, 'deadline')) {
    const parsed = parseDeadline(body.deadline)
    if (parsed.error) return fail(res, StatusCodes.BAD_REQUEST, 'Deadline không hợp lệ')
    const previousTime = card.deadline ? card.deadline.getTime() : null
    const nextTime = parsed.value ? parsed.value.getTime() : null
    if (previousTime !== nextTime) {
      if (locked) return fail(res, StatusCodes.FORBIDDEN, lockedMessage)
      changes.push(parsed.value ? 'Cập nhật deadline' : 'Xóa deadline')
      card.deadline = parsed.value
    }
  }

  if (Object.hasOwn(body, 'estimate')) {
    const estimate = parseEstimate(body.estimate)
    if (estimate.error) {
      return fail(res, StatusCodes.BAD_REQUEST, `Ước lượng phải là số từ 0 đến ${MAX_ESTIMATE} giờ`)
    }
    if (estimate.value !== (card.estimate ?? null)) {
      if (locked) return fail(res, StatusCodes.FORBIDDEN, lockedMessage)
      changes.push(`Ước lượng: ${card.estimate ?? '-'} → ${estimate.value ?? '-'} giờ`)
      card.estimate = estimate.value
    }
  }

  let addedIds = []
  if (Object.hasOwn(body, 'assignees')) {
    if (!Array.isArray(body.assignees)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Danh sách thành viên không hợp lệ')
    }
    const uniqueIds = [...new Set(body.assignees.map(String))]
    if (uniqueIds.some((id) => !mongoose.isValidObjectId(id))) {
      return fail(res, StatusCodes.BAD_REQUEST, 'ID thành viên không hợp lệ')
    }
    // Chỉ kiểm tra người mới thêm: người đã ở trong thẻ (kể cả đã bị khóa / chuyển sang chỉ xem)
    // không được chặn việc lưu các thay đổi khác của thẻ
    const currentIds = new Set((card.assignees || []).map(String))
    addedIds = uniqueIds.filter((id) => !currentIds.has(id))
    const sameMembers =
      uniqueIds.length === currentIds.size && uniqueIds.every((id) => currentIds.has(id))
    if (!sameMembers) {
      const nextIdSet = new Set(uniqueIds)
      for (const task of card.tasks || []) {
        if (!task.isDone && task.assigneeId && !nextIdSet.has(String(task.assigneeId))) {
          task.assigneeId = null
        }
      }
      card.assignees = uniqueIds
      changes.push(`Cập nhật thành viên (${uniqueIds.length} người)`)
    }
  }

  if (changes.length > 0) {
    if (addedIds.length > 0) {
      await mongoose.connection.transaction(async (session) => {
        await Workspace.updateOne({ _id: workspaceId }, { $inc: { __v: 1 } }, { session })
        const allowedUserIds = await getWorkspaceUserIds(workspaceId, session)
        if (addedIds.some((id) => !allowedUserIds.has(id))) {
          throw Object.assign(
            new Error(
              'Chỉ được gán thành viên đang hoạt động của workspace (không gồm người chỉ xem)'
            ),
            { statusCode: StatusCodes.BAD_REQUEST }
          )
        }
        await card.save({ session })
      })
    } else {
      await card.save()
    }
    await logCardAction(req, 'BOARD_CARD_UPDATE', `Cập nhật thẻ "${card.title}"`, {
      cardId: card._id,
      changes,
    })
    const serialized = await emitCardSnapshot(
      req,
      workspaceId,
      card._id,
      'card:updated',
      `đã cập nhật thẻ "${card.title}"`
    )
    if (serialized) return ok(res, serialized)
  }

  return respondWithCard(res, card._id, workspaceId)
})

// PATCH /workspace/:id/board/cards/:cardId/move
// Quyền:
// • ADMIN / LEAD (PM): di chuyển thẻ bất kỳ, kể cả vào / ra khỏi cột hoàn thành
// • Thành viên (dev): chỉ thẻ được gán cho mình, và chỉ giữa các cột KHÔNG phải cột hoàn thành
// Body: { targetColumnId, targetIndex? }
const moveCard = handle(async (req, res) => {
  const { cardId } = req.params
  const { targetColumnId, targetIndex } = req.body || {}

  if (!mongoose.isValidObjectId(cardId) || !mongoose.isValidObjectId(targetColumnId)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Dữ liệu di chuyển thẻ không hợp lệ')
  }

  const workspaceId = req.workspaceAccess.workspaceId
  const board = await ensureBoard(workspaceId, req.user?._id)
  const isManager = isManagerRole(req.workspaceAccess.role)
  const isAdmin = isAdminUser(req.user)
  const moveReason =
    typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : ''
  const now = new Date()

  let movedCardId = null
  let movedCardTitle = ''
  let fromColumnId = null
  let fromColumnName = '?'
  let toColumnId = null
  let toColumnName = ''

  // Khóa ghi Board trong transaction và đọc lại freshBoard / freshTargetColumn / freshCard để chống stale read & write-skew
  await mongoose.connection.transaction(async (session) => {
    const freshBoard = await Board.findOneAndUpdate(
      { _id: board._id },
      { $inc: { __v: 1 } },
      { session, returnDocument: 'after' }
    )
    const freshTargetColumn = freshBoard?.columns.id(targetColumnId)
    if (!freshTargetColumn) {
      throw Object.assign(new Error('Không tìm thấy cột đích'), {
        statusCode: StatusCodes.NOT_FOUND,
      })
    }

    const freshCard = await Card.findOne({
      _id: cardId,
      workspaceId,
      boardId: freshBoard._id,
      archivedAt: null,
    }).session(session)
    if (!freshCard) {
      throw Object.assign(new Error('Không tìm thấy thẻ công việc'), {
        statusCode: StatusCodes.NOT_FOUND,
      })
    }

    const freshSourceColumn = freshBoard.columns.id(freshCard.columnId)
    if (!isManager) {
      if (isViewerMember(req) || !canInteractWithCard(req, freshCard)) {
        throw Object.assign(new Error('Bạn phải được gán vào thẻ này mới có thể di chuyển'), {
          statusCode: StatusCodes.FORBIDDEN,
        })
      }
      if (freshTargetColumn.isDone) {
        throw Object.assign(
          new Error('Chỉ PM hoặc quản trị viên mới được chuyển thẻ sang cột hoàn thành'),
          { statusCode: StatusCodes.FORBIDDEN }
        )
      }
      if (freshSourceColumn?.isDone) {
        throw Object.assign(
          new Error(
            'Thẻ đã hoàn thành, chỉ PM hoặc quản trị viên mới được chuyển ra khỏi cột hoàn thành'
          ),
          { statusCode: StatusCodes.FORBIDDEN }
        )
      }
    }

    const wasDone = !!freshSourceColumn?.isDone
    let completionUpdate = null
    if (freshTargetColumn.isDone && (!wasDone || !freshCard.completedAt)) {
      const prev = freshCard.previousCompletion
      completionUpdate = prev?.completedAt
        ? {
            completedAt: prev.completedAt,
            completedBy: prev.completedBy ?? req.user._id,
            completedAssignees: Array.isArray(prev.completedAssignees)
              ? prev.completedAssignees
              : [...freshCard.assignees],
            previousCompletion: null,
          }
        : {
            completedAt: now,
            completedBy: req.user._id,
            completedAssignees: [...freshCard.assignees],
            previousCompletion: null,
          }
    } else if (!freshTargetColumn.isDone && (wasDone || freshCard.completedAt)) {
      if (
        freshCard.completedAt &&
        (await isDateInLockedKpiMonth(freshCard.completedAt, { now, session }))
      ) {
        if (!isAdmin) {
          throw Object.assign(
            new Error(
              'Thẻ đã hoàn thành thuộc tháng trước hoặc tháng đã chốt KPI, chỉ quản trị viên được di chuyển ra khỏi cột hoàn thành'
            ),
            { statusCode: StatusCodes.FORBIDDEN }
          )
        }
        if (!moveReason) {
          throw Object.assign(
            new Error(
              'Vui lòng nhập lý do khi di chuyển thẻ đã hoàn thành thuộc tháng trước hoặc tháng đã chốt KPI'
            ),
            { statusCode: StatusCodes.BAD_REQUEST }
          )
        }
      }
      // Giữ previousCompletion khi rời cột done để updateCard/deleteCard không bị lách khóa KPI
      completionUpdate = {
        completedAt: null,
        completedBy: null,
        completedAssignees: [],
        previousCompletion: freshCard.completedAt
          ? {
              completedAt: freshCard.completedAt,
              completedBy: freshCard.completedBy,
              completedAssignees: freshCard.completedAssignees,
            }
          : freshCard.previousCompletion,
      }
    }

    const siblingCards = await Card.find({
      boardId: freshBoard._id,
      columnId: freshTargetColumn._id,
      _id: { $ne: freshCard._id },
      archivedAt: null,
    })
      .sort({ order: 1, createdAt: 1 })
      .session(session)

    const insertAt =
      typeof targetIndex === 'number' && Number.isInteger(targetIndex)
        ? Math.max(0, Math.min(targetIndex, siblingCards.length))
        : siblingCards.length

    siblingCards.splice(insertAt, 0, freshCard)

    await Card.bulkWrite(
      siblingCards.map((item, idx) => ({
        updateOne: {
          filter: { _id: item._id, archivedAt: null },
          update: {
            $set: {
              columnId: freshTargetColumn._id,
              order: (idx + 1) * ORDER_STEP,
              ...(completionUpdate && String(item._id) === String(freshCard._id)
                ? completionUpdate
                : {}),
            },
          },
        },
      })),
      { session }
    )

    movedCardId = freshCard._id
    movedCardTitle = freshCard.title
    fromColumnId = freshSourceColumn?._id ?? null
    fromColumnName = freshSourceColumn?.name || '?'
    toColumnId = freshTargetColumn._id
    toColumnName = freshTargetColumn.name
  })

  if (String(fromColumnId) !== String(toColumnId)) {
    await logCardAction(
      req,
      'BOARD_CARD_MOVE',
      `Chuyển thẻ "${movedCardTitle}" từ "${fromColumnName}" sang "${toColumnName}"`,
      {
        cardId: movedCardId,
        fromColumnId,
        toColumnId,
        ...(moveReason ? { reason: moveReason } : {}),
      }
    )
  }

  emitWorkspaceEvent(workspaceId, 'card:moved', {
    ...actorOf(req),
    cardId: String(movedCardId),
    targetColumnId: String(toColumnId),
    summary:
      String(fromColumnId) !== String(toColumnId)
        ? `đã chuyển thẻ "${movedCardTitle}" sang "${toColumnName}"`
        : `đã sắp xếp lại thẻ "${movedCardTitle}"`,
  })

  return respondWithCard(res, movedCardId, workspaceId)
})

// DELETE /workspace/:id/board/cards/:cardId
// Quyền: ADMIN hoặc LEAD (PM)
const deleteCard = handle(async (req, res) => {
  const { cardId } = req.params
  if (!mongoose.isValidObjectId(cardId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')
  }

  const workspaceId = req.workspaceAccess.workspaceId
  const card = await Card.findOne({ _id: cardId, workspaceId })
  if (!card) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')

  if (
    card.completedAt ||
    card.previousCompletion?.completedAt ||
    card.archivedTasks.length > 0 ||
    card.tasks.some((task) => task.completedAt)
  ) {
    // Đã có công việc hoàn thành: chỉ ẩn thẻ, KPI quá khứ giữ nguyên
    await Card.updateOne({ _id: card._id }, { $set: { archivedAt: new Date() } }, { timestamps: false })
  } else {
    await Card.deleteOne({ _id: card._id })
    await CardComment.deleteMany({ cardId: card._id, workspaceId })
  }

  await logCardAction(req, 'BOARD_CARD_DELETE', `Xóa thẻ "${card.title}"`, {
    cardId: card._id,
    title: card.title,
  })

  emitWorkspaceEvent(workspaceId, 'card:deleted', {
    ...actorOf(req),
    cardId: String(card._id),
    summary: `đã xóa thẻ "${card.title}"`,
  })

  return ok(res, { _id: card._id })
})

// POST /workspace/:id/board/cards/:cardId/tasks
// Quyền: ADMIN, LEAD (PM), hoặc thành viên được assign vào thẻ
// • Thành viên tạo task -> tự động gán cho chính người tạo
// • PM / Admin tạo task -> có thể truyền assigneeId để gán cho người khác (hoặc để null)
const createCardTask = handle(async (req, res) => {
  const { cardId } = req.params
  if (!mongoose.isValidObjectId(cardId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')
  }

  const workspaceId = req.workspaceAccess.workspaceId
  const card = await Card.findOne({ _id: cardId, workspaceId })
  if (!card) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')

  if (!canInteractWithCard(req, card)) {
    return fail(res, StatusCodes.FORBIDDEN, 'Bạn phải được gán vào thẻ này mới có thể thêm task')
  }

  const title = normalizeLine(req.body?.title)
  if (!title || title.length > MAX_TASK_LENGTH) {
    return fail(res, StatusCodes.BAD_REQUEST, `Tên task phải từ 1 đến ${MAX_TASK_LENGTH} ký tự`)
  }

  const workspaceRole = req.workspaceAccess.role
  const isManager = isManagerRole(workspaceRole)
  let assigneeId = null

  if (!isManager) {
    // Thành viên tạo task -> mặc định gán cho chính người tạo
    assigneeId = req.user._id
  } else if (req.body?.assigneeId) {
    if (!mongoose.isValidObjectId(req.body.assigneeId)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Người được gán task không hợp lệ')
    }
    // Chỉ được gán task cho người đã được gán vào thẻ
    if (!cardHasAssignee(card, req.body.assigneeId)) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        'Chỉ được gán task cho người đã được gán vào thẻ này'
      )
    }
    assigneeId = req.body.assigneeId
  }

  card.tasks.push({
    title,
    isDone: false,
    assigneeId,
    createdBy: req.user._id,
  })
  await card.save()
  await logCardAction(req, 'BOARD_TASK_CREATE', `Thêm task "${title}" vào thẻ "${card.title}"`, {
    cardId: card._id,
    taskId: card.tasks[card.tasks.length - 1]._id,
  })

  const serialized = await emitCardSnapshot(
    req,
    workspaceId,
    card._id,
    'card:updated',
    `đã thêm task "${title}" vào thẻ "${card.title}"`
  )
  return serialized ? ok(res, serialized, StatusCodes.CREATED) : respondWithCard(res, card._id, workspaceId, StatusCodes.CREATED)
})

// PATCH /workspace/:id/board/cards/:cardId/tasks/:taskId
// Body: { title?, isDone?, assigneeId? }
const updateCardTask = handle(async (req, res) => {
  const { cardId, taskId } = req.params
  if (!mongoose.isValidObjectId(cardId) || !mongoose.isValidObjectId(taskId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy task')
  }

  const workspaceId = req.workspaceAccess.workspaceId
  const card = await Card.findOne({ _id: cardId, workspaceId })
  if (!card) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')

  const task = card.tasks.id(taskId)
  if (!task) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy task')

  // Người chỉ xem (VIEWER) không được sửa task, kể cả khi vẫn còn trong danh sách người được gán của thẻ
  if (isViewerMember(req)) {
    return fail(res, StatusCodes.FORBIDDEN, 'Bạn chỉ có quyền xem, không thể cập nhật task')
  }

  const workspaceRole = req.workspaceAccess.role
  const isManager = isManagerRole(workspaceRole)
  const isCardAssignee = (card.assignees || []).some((id) => sameId(id, req.user._id))
  const isTaskAssignee = task.assigneeId && sameId(task.assigneeId, req.user._id)

  if (!isManager && !isCardAssignee && !isTaskAssignee) {
    return fail(res, StatusCodes.FORBIDDEN, 'Bạn không có quyền cập nhật task này')
  }

  const body = req.body || {}
  const snapshot = () => ({
    title: task.title,
    isDone: task.isDone,
    assigneeId: task.assigneeId ? String(task.assigneeId) : null,
  })
  const before = snapshot()

  if (Object.hasOwn(body, 'title')) {
    const title = normalizeLine(body.title)
    if (!title || title.length > MAX_TASK_LENGTH) {
      return fail(res, StatusCodes.BAD_REQUEST, `Tên task phải từ 1 đến ${MAX_TASK_LENGTH} ký tự`)
    }
    task.title = title
  }

  if (Object.hasOwn(body, 'isDone')) {
    if (typeof body.isDone !== 'boolean') {
      return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái hoàn thành không hợp lệ')
    }
    // Bỏ tick làm mất công của người được tính KPI: chỉ chính người đó, Lead hoặc admin
    const creditedId = task.assigneeId ?? task.completedBy
    if (task.isDone && !body.isDone && !isManager && creditedId && !sameId(creditedId, req.user._id)) {
      return fail(res, StatusCodes.FORBIDDEN, 'Chỉ người làm task, PM hoặc quản trị viên được bỏ hoàn thành')
    }
    if (
      task.isDone &&
      !body.isDone &&
      !isAdminUser(req.user) &&
      (await isDateInLockedKpiMonth(task.completedAt))
    ) {
      return fail(
        res,
        StatusCodes.FORBIDDEN,
        'Task đã hoàn thành thuộc tháng trước hoặc tháng đã chốt KPI, chỉ quản trị viên được bỏ hoàn thành'
      )
    }
    // Chỉ ghi mốc khi trạng thái thực sự đổi (gửi lại cùng giá trị không làm mất mốc cũ)
    if (task.isDone !== body.isDone) {
      task.isDone = body.isDone
      task.completedAt = body.isDone ? new Date() : null
      task.completedBy = body.isDone ? req.user._id : null
    }
  }

  // Chỉ ADMIN hoặc LEAD mới được đổi người thực hiện task
  if (Object.hasOwn(body, 'assigneeId')) {
    if (!isManager) {
      return fail(
        res,
        StatusCodes.FORBIDDEN,
        'Chỉ quản trị viên hoặc PM mới được đổi người làm task'
      )
    }
    if (body.assigneeId === null || body.assigneeId === '') {
      task.assigneeId = null
    } else {
      if (!mongoose.isValidObjectId(body.assigneeId)) {
        return fail(res, StatusCodes.BAD_REQUEST, 'Người được gán task không hợp lệ')
      }
      // Giữ nguyên người cũ thì không cần kiểm tra lại (kể cả khi họ đã bị gỡ khỏi thẻ)
      if (
        String(body.assigneeId) !== String(task.assigneeId ?? '') &&
        !cardHasAssignee(card, body.assigneeId)
      ) {
        return fail(
          res,
          StatusCodes.BAD_REQUEST,
          'Chỉ được gán task cho người đã được gán vào thẻ này'
        )
      }
      task.assigneeId = body.assigneeId
    }
  }

  await card.save()
  const after = snapshot()
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    await logCardAction(req, 'BOARD_TASK_UPDATE', `Cập nhật task "${task.title}" của thẻ "${card.title}"`, {
      cardId: card._id,
      taskId: task._id,
      before,
      after,
    })
    const serialized = await emitCardSnapshot(
      req,
      workspaceId,
      card._id,
      'card:updated',
      `đã cập nhật task "${task.title}"`
    )
    if (serialized) return ok(res, serialized)
  }
  return respondWithCard(res, card._id, workspaceId)
})

// DELETE /workspace/:id/board/cards/:cardId/tasks/:taskId
const deleteCardTask = handle(async (req, res) => {
  const { cardId, taskId } = req.params
  if (!mongoose.isValidObjectId(cardId) || !mongoose.isValidObjectId(taskId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy task')
  }

  const workspaceId = req.workspaceAccess.workspaceId
  const card = await Card.findOne({ _id: cardId, workspaceId })
  if (!card) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')

  const task = card.tasks.id(taskId)
  if (!task) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy task')

  if (isViewerMember(req)) {
    return fail(res, StatusCodes.FORBIDDEN, 'Bạn chỉ có quyền xem, không thể xóa task')
  }

  const workspaceRole = req.workspaceAccess.role
  const isManager = isManagerRole(workspaceRole)
  const isCreator = sameId(task.createdBy, req.user._id)

  if (!isManager && (!isCreator || !cardHasAssignee(card, req.user._id))) {
    return fail(res, StatusCodes.FORBIDDEN, 'Bạn không có quyền xóa task này')
  }

  const removedTitle = task.title
  if (task.isDone) card.archivedTasks.push(task.toObject())
  card.tasks.pull(taskId)
  await card.save()
  await logCardAction(req, 'BOARD_TASK_DELETE', `Xóa task "${removedTitle}" của thẻ "${card.title}"`, {
    cardId: card._id,
    taskId,
  })
  const serialized = await emitCardSnapshot(
    req,
    workspaceId,
    card._id,
    'card:updated',
    `đã xóa task "${removedTitle}"`
  )
  return serialized ? ok(res, serialized) : respondWithCard(res, card._id, workspaceId)
})

// POST /workspace/:id/board/cards/:cardId/comments
// Quyền: ADMIN, LEAD (PM), hoặc thành viên được assign vào thẻ
const createCardComment = handle(async (req, res) => {
  const { cardId } = req.params
  if (!mongoose.isValidObjectId(cardId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')
  }

  const workspaceId = req.workspaceAccess.workspaceId
  const card = await Card.findOne({ _id: cardId, workspaceId }).select('assignees').lean()
  if (!card) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')

  if (!canInteractWithCard(req, card)) {
    return fail(
      res,
      StatusCodes.FORBIDDEN,
      'Chỉ quản trị viên, PM hoặc thành viên trong thẻ mới được bình luận'
    )
  }

  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : ''
  if (!content || content.length > MAX_COMMENT_LENGTH) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      `Nội dung bình luận phải từ 1 đến ${MAX_COMMENT_LENGTH} ký tự`
    )
  }

  const comment = await CardComment.create({
    workspaceId,
    cardId: card._id,
    authorId: req.user._id,
    // Enum chỉ có ADMIN / LEAD / MEMBER: người chỉ xem (nếu còn được gán từ trước) lưu là MEMBER
    authorProjectRole: req.workspaceAccess.role === 'VIEWER' ? 'MEMBER' : req.workspaceAccess.role,
    content,
  })

  await comment.populate('authorId', USER_SELECT)
  const serializedComment = serializeComment(comment)
  emitWorkspaceEvent(workspaceId, 'card:comment_added', {
    ...actorOf(req),
    cardId: String(card._id),
    comment: serializedComment,
    summary: 'đã bình luận trong một thẻ công việc',
  })
  if (Array.isArray(card.assignees) && card.assignees.length > 0) {
    await notifyUsers(
      card.assignees,
      {
        type: 'WORKSPACE_CARD',
        title: `${actorOf(req).actorName} đã bình luận trên thẻ`,
        body: content,
        link: `/workspace/${workspaceId}`,
      },
      { excludeUserId: req.user._id }
    )
  }

  return ok(res, serializedComment, StatusCodes.CREATED)
})

export {
  listBoardCards,
  getCardDetail,
  createCard,
  updateCard,
  moveCard,
  deleteCard,
  createCardTask,
  updateCardTask,
  deleteCardTask,
  createCardComment,
}
