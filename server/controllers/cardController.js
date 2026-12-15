import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Project from '#models/Project.js'
import ProjectMember from '#models/ProjectMember.js'
import Card from '#models/Card.js'
import CardComment from '#models/CardComment.js'
import { fail } from '#utils/response.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { parseDeadline } from '#utils/time.js'
import { ORDER_STEP, ensureBoard } from '#utils/board.js'
import { serializeCard, serializeComment } from '#utils/card.js'
import { sanitizeDescription } from '#utils/richText.js'

const MAX_TITLE_LENGTH = 200
// Tính cả thẻ HTML định dạng, nên lớn hơn giới hạn văn bản thuần trước đây (20000)
const MAX_DESCRIPTION_LENGTH = 50000
const MAX_TASK_LENGTH = 200
const MAX_COMMENT_LENGTH = 5000

const USER_SELECT = 'displayName username role'

const sameId = (a, b) => String(a?._id ?? a) === String(b?._id ?? b)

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

const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res)
  } catch (error) {
    if (error?.name === 'VersionError') {
      return fail(
        res,
        StatusCodes.CONFLICT,
        'Dữ liệu thẻ vừa được người khác cập nhật, vui lòng tải lại'
      )
    }
    next(error)
  }
}

const populateCard = (query) =>
  query
    .populate('assignees', USER_SELECT)
    .populate('tasks.assigneeId', USER_SELECT)
    .populate('tasks.createdBy', USER_SELECT)
    .populate('createdBy', USER_SELECT)

const loadPopulatedCard = (cardId, projectId) =>
  populateCard(Card.findOne({ _id: cardId, projectId }))

const respondWithCard = async (res, cardId, projectId, status = StatusCodes.OK) => {
  const [card, commentCount] = await Promise.all([
    loadPopulatedCard(cardId, projectId),
    CardComment.countDocuments({ cardId, projectId }),
  ])
  if (!card) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')
  return res.status(status).json({
    success: true,
    data: serializeCard(card, commentCount),
  })
}

const logCardAction = async (req, action, summary, details) => {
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

// Tập userId được phép gán vào thẻ / task: Lead + thành viên MEMBER đang hoạt động.
// VIEWER (chỉ xem) và tài khoản bị khóa không được gán, nên cũng không thể thao tác trong thẻ.
const getProjectUserIds = async (projectId) => {
  const [project, members] = await Promise.all([
    Project.findById(projectId).select('leadId').populate('leadId', 'isActive').lean(),
    ProjectMember.find({ projectId, role: { $ne: 'VIEWER' } })
      .select('userId')
      .populate('userId', 'isActive')
      .lean(),
  ])
  const ids = new Set()
  for (const member of members) {
    if (member.userId && member.userId.isActive !== false) ids.add(String(member.userId._id))
  }
  if (project?.leadId && project.leadId.isActive !== false) ids.add(String(project.leadId._id))
  return ids
}

// Kiểm tra quyền thao tác bên trong thẻ: Admin, Lead (PM), hoặc thành viên được assign vào thẻ
const canInteractWithCard = (req, card) => {
  const role = req.projectAccess.role
  if (role === 'ADMIN' || role === 'LEAD') return true
  return (card.assignees || []).some((id) => sameId(id, req.user._id))
}

// Thành viên bị đặt ở vai trò chỉ xem (VIEWER) không được tạo / di chuyển thẻ
const isViewerMember = async (req) =>
  req.projectAccess.role === 'MEMBER' &&
  !!(await ProjectMember.exists({
    projectId: req.projectAccess.projectId,
    userId: req.user._id,
    role: 'VIEWER',
  }))

const cardHasAssignee = (card, userId) =>
  (card.assignees || []).some((id) => sameId(id, userId))

// GET /projects/:id/board/cards
// Lấy toàn bộ thẻ của bảng (dùng cho BoardDetailPage)
const listBoardCards = handle(async (req, res) => {
  const projectId = req.projectAccess.projectId
  const board = await ensureBoard(projectId, req.user?._id)

  const cards = await populateCard(
    Card.find({ projectId, boardId: board._id }).sort({ columnId: 1, order: 1, createdAt: 1 })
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

  const data = cards.map((card) =>
    serializeCard(card, commentMap.get(String(card._id)) || 0)
  )

  return res.status(StatusCodes.OK).json({ success: true, data })
})

// GET /projects/:id/board/cards/:cardId
// Lấy chi tiết thẻ + danh sách comment (dùng khi mở Modal 2 cột)
const getCardDetail = handle(async (req, res) => {
  const { cardId } = req.params
  if (!mongoose.isValidObjectId(cardId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')
  }

  const projectId = req.projectAccess.projectId
  const card = await loadPopulatedCard(cardId, projectId)
  if (!card) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')

  const comments = await CardComment.find({ projectId, cardId: card._id })
    .populate('authorId', USER_SELECT)
    .sort({ createdAt: 1 })

  return res.status(StatusCodes.OK).json({
    success: true,
    data: {
      card: serializeCard(card, comments.length),
      comments: comments.map(serializeComment),
    },
  })
})

// POST /projects/:id/board/cards
// Quyền: ADMIN, LEAD (PM) hoặc thành viên dự án (trừ người chỉ xem)
// • ADMIN / LEAD: chọn người được gán, nhập ước lượng, tạo ở bất kỳ cột nào
// • Thành viên (dev): thẻ tự gán cho chính người tạo, không nhập ước lượng, không tạo ở cột hoàn thành
// Body: { columnId, title, description?, deadline?, estimate?, assignees? }
const createCard = handle(async (req, res) => {
  const projectId = req.projectAccess.projectId
  const { columnId } = req.body || {}
  const isManager = req.projectAccess.role === 'ADMIN' || req.projectAccess.role === 'LEAD'
  if (!isManager && (await isViewerMember(req))) {
    return fail(res, StatusCodes.FORBIDDEN, 'Người chỉ xem không được tạo thẻ')
  }

  if (!mongoose.isValidObjectId(columnId)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Cột không hợp lệ')
  }

  const title = normalizeLine(req.body?.title)
  if (!title || title.length > MAX_TITLE_LENGTH) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      `Tên thẻ phải từ 1 đến ${MAX_TITLE_LENGTH} ký tự`
    )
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
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      `Ước lượng phải là số từ 0 đến ${MAX_ESTIMATE} giờ`
    )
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
    const allowedUserIds = await getProjectUserIds(projectId)
    if (assignees.some((id) => !allowedUserIds.has(id))) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        'Chỉ được gán thành viên đang hoạt động của dự án (không gồm người chỉ xem)'
      )
    }
  }

  const board = await ensureBoard(projectId, req.user?._id)
  const column = board.columns.id(columnId)
  if (!column) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy cột')
  if (!isManager && column.isDone) {
    return fail(
      res,
      StatusCodes.FORBIDDEN,
      'Chỉ PM hoặc quản trị viên mới được tạo thẻ ở cột hoàn thành'
    )
  }

  const lastCard = await Card.findOne({ boardId: board._id, columnId: column._id })
    .sort({ order: -1 })
    .select('order')
    .lean()

  const order = (lastCard?.order || 0) + ORDER_STEP

  const card = await Card.create({
    projectId,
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
  })

  await logCardAction(req, 'BOARD_CARD_CREATE', `Tạo thẻ "${title}" ở cột "${column.name}"`, {
    cardId: card._id,
    columnId: column._id,
    title,
  })

  return respondWithCard(res, card._id, projectId, StatusCodes.CREATED)
})

// PATCH /projects/:id/board/cards/:cardId
// Quyền: ADMIN hoặc LEAD (PM)
// Body: { title?, description?, deadline?, estimate?, assignees? }
const updateCard = handle(async (req, res) => {
  const { cardId } = req.params
  if (!mongoose.isValidObjectId(cardId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')
  }

  const projectId = req.projectAccess.projectId
  const card = await Card.findOne({ _id: cardId, projectId })
  if (!card) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')

  const body = req.body || {}
  const changes = []

  if (Object.hasOwn(body, 'title')) {
    const title = normalizeLine(body.title)
    if (!title || title.length > MAX_TITLE_LENGTH) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        `Tên thẻ phải từ 1 đến ${MAX_TITLE_LENGTH} ký tự`
      )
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
      changes.push(parsed.value ? 'Cập nhật deadline' : 'Xóa deadline')
      card.deadline = parsed.value
    }
  }

  if (Object.hasOwn(body, 'estimate')) {
    const estimate = parseEstimate(body.estimate)
    if (estimate.error) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        `Ước lượng phải là số từ 0 đến ${MAX_ESTIMATE} giờ`
      )
    }
    if (estimate.value !== (card.estimate ?? null)) {
      changes.push(`Ước lượng: ${card.estimate ?? '-'} → ${estimate.value ?? '-'} giờ`)
      card.estimate = estimate.value
    }
  }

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
    const addedIds = uniqueIds.filter((id) => !currentIds.has(id))
    if (addedIds.length > 0) {
      const allowedUserIds = await getProjectUserIds(projectId)
      if (addedIds.some((id) => !allowedUserIds.has(id))) {
        return fail(
          res,
          StatusCodes.BAD_REQUEST,
          'Chỉ được gán thành viên đang hoạt động của dự án (không gồm người chỉ xem)'
        )
      }
    }
    const sameMembers =
      uniqueIds.length === currentIds.size && uniqueIds.every((id) => currentIds.has(id))
    if (!sameMembers) {
      card.assignees = uniqueIds
      changes.push(`Cập nhật thành viên (${uniqueIds.length} người)`)
    }
  }

  if (changes.length > 0) {
    await card.save()
    await logCardAction(req, 'BOARD_CARD_UPDATE', `Cập nhật thẻ "${card.title}"`, {
      cardId: card._id,
      changes,
    })
  }

  return respondWithCard(res, card._id, projectId)
})

// PATCH /projects/:id/board/cards/:cardId/move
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

  const projectId = req.projectAccess.projectId
  const board = await ensureBoard(projectId, req.user?._id)
  const targetColumn = board.columns.id(targetColumnId)
  if (!targetColumn) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy cột đích')

  const card = await Card.findOne({ _id: cardId, projectId, boardId: board._id })
  if (!card) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')

  const sourceColumn = board.columns.id(card.columnId)

  const isManager = req.projectAccess.role === 'ADMIN' || req.projectAccess.role === 'LEAD'
  if (!isManager) {
    if ((await isViewerMember(req)) || !canInteractWithCard(req, card)) {
      return fail(
        res,
        StatusCodes.FORBIDDEN,
        'Bạn phải được gán vào thẻ này mới có thể di chuyển'
      )
    }
    if (targetColumn.isDone) {
      return fail(
        res,
        StatusCodes.FORBIDDEN,
        'Chỉ PM hoặc quản trị viên mới được chuyển thẻ sang cột hoàn thành'
      )
    }
    if (sourceColumn?.isDone) {
      return fail(
        res,
        StatusCodes.FORBIDDEN,
        'Thẻ đã hoàn thành, chỉ PM hoặc quản trị viên mới được chuyển ra khỏi cột hoàn thành'
      )
    }
  }

  // Lấy các thẻ ở cột đích (loại trừ chính thẻ đang kéo) để chèn đúng vị trí và chuẩn hóa lại order
  const siblingCards = await Card.find({
    boardId: board._id,
    columnId: targetColumn._id,
    _id: { $ne: card._id },
  }).sort({ order: 1, createdAt: 1 })

  const insertAt =
    typeof targetIndex === 'number' && Number.isInteger(targetIndex)
      ? Math.max(0, Math.min(targetIndex, siblingCards.length))
      : siblingCards.length

  siblingCards.splice(insertAt, 0, card)
  card.columnId = targetColumn._id

  // Mốc hoàn thành cho KPI: vào cột isDone thì ghi nhận, rời khỏi thì xóa
  const wasDone = !!sourceColumn?.isDone
  let completion = null
  if (targetColumn.isDone && (!wasDone || !card.completedAt)) {
    completion = {
      completedAt: new Date(),
      completedBy: req.user._id,
      completedAssignees: [...card.assignees],
    }
  } else if (!targetColumn.isDone && (wasDone || card.completedAt)) {
    completion = { completedAt: null, completedBy: null, completedAssignees: [] }
  }

  await Card.bulkWrite(
    siblingCards.map((item, idx) => ({
      updateOne: {
        filter: { _id: item._id },
        update: {
          $set: {
            columnId: targetColumn._id,
            order: (idx + 1) * ORDER_STEP,
            ...(completion && String(item._id) === String(card._id) ? completion : {}),
          },
        },
      },
    }))
  )

  if (String(sourceColumn?._id) !== String(targetColumn._id)) {
    await logCardAction(
      req,
      'BOARD_CARD_MOVE',
      `Chuyển thẻ "${card.title}" từ "${sourceColumn?.name || '?'}" sang "${targetColumn.name}"`,
      {
        cardId: card._id,
        fromColumnId: sourceColumn?._id,
        toColumnId: targetColumn._id,
      }
    )
  }

  return respondWithCard(res, card._id, projectId)
})

// DELETE /projects/:id/board/cards/:cardId
// Quyền: ADMIN hoặc LEAD (PM)
const deleteCard = handle(async (req, res) => {
  const { cardId } = req.params
  if (!mongoose.isValidObjectId(cardId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')
  }

  const projectId = req.projectAccess.projectId
  const card = await Card.findOneAndDelete({ _id: cardId, projectId })
  if (!card) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')

  await CardComment.deleteMany({ cardId: card._id, projectId })

  await logCardAction(req, 'BOARD_CARD_DELETE', `Xóa thẻ "${card.title}"`, {
    cardId: card._id,
    title: card.title,
  })

  return res.status(StatusCodes.OK).json({
    success: true,
    data: { _id: card._id },
  })
})

// POST /projects/:id/board/cards/:cardId/tasks
// Quyền: ADMIN, LEAD (PM), hoặc thành viên được assign vào thẻ
// • Thành viên tạo task -> tự động gán cho chính người tạo
// • PM / Admin tạo task -> có thể truyền assigneeId để gán cho người khác (hoặc để null)
const createCardTask = handle(async (req, res) => {
  const { cardId } = req.params
  if (!mongoose.isValidObjectId(cardId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')
  }

  const projectId = req.projectAccess.projectId
  const card = await Card.findOne({ _id: cardId, projectId })
  if (!card) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')

  if (!canInteractWithCard(req, card)) {
    return fail(
      res,
      StatusCodes.FORBIDDEN,
      'Bạn phải được gán vào thẻ này mới có thể thêm task'
    )
  }

  const title = normalizeLine(req.body?.title)
  if (!title || title.length > MAX_TASK_LENGTH) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      `Tên task phải từ 1 đến ${MAX_TASK_LENGTH} ký tự`
    )
  }

  const projectRole = req.projectAccess.role
  const isManager = projectRole === 'ADMIN' || projectRole === 'LEAD'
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

  return respondWithCard(res, card._id, projectId, StatusCodes.CREATED)
})

// PATCH /projects/:id/board/cards/:cardId/tasks/:taskId
// Body: { title?, isDone?, assigneeId? }
const updateCardTask = handle(async (req, res) => {
  const { cardId, taskId } = req.params
  if (!mongoose.isValidObjectId(cardId) || !mongoose.isValidObjectId(taskId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy task')
  }

  const projectId = req.projectAccess.projectId
  const card = await Card.findOne({ _id: cardId, projectId })
  if (!card) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')

  const task = card.tasks.id(taskId)
  if (!task) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy task')

  const projectRole = req.projectAccess.role
  const isManager = projectRole === 'ADMIN' || projectRole === 'LEAD'
  const isCardAssignee = (card.assignees || []).some((id) => sameId(id, req.user._id))
  const isTaskAssignee = task.assigneeId && sameId(task.assigneeId, req.user._id)

  if (!isManager && !isCardAssignee && !isTaskAssignee) {
    return fail(res, StatusCodes.FORBIDDEN, 'Bạn không có quyền cập nhật task này')
  }

  const body = req.body || {}

  if (Object.hasOwn(body, 'title')) {
    const title = normalizeLine(body.title)
    if (!title || title.length > MAX_TASK_LENGTH) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        `Tên task phải từ 1 đến ${MAX_TASK_LENGTH} ký tự`
      )
    }
    task.title = title
  }

  if (Object.hasOwn(body, 'isDone')) {
    if (typeof body.isDone !== 'boolean') {
      return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái hoàn thành không hợp lệ')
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
      return fail(res, StatusCodes.FORBIDDEN, 'Chỉ quản trị viên hoặc PM mới được đổi người làm task')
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
  return respondWithCard(res, card._id, projectId)
})

// DELETE /projects/:id/board/cards/:cardId/tasks/:taskId
const deleteCardTask = handle(async (req, res) => {
  const { cardId, taskId } = req.params
  if (!mongoose.isValidObjectId(cardId) || !mongoose.isValidObjectId(taskId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy task')
  }

  const projectId = req.projectAccess.projectId
  const card = await Card.findOne({ _id: cardId, projectId })
  if (!card) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')

  const task = card.tasks.id(taskId)
  if (!task) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy task')

  const projectRole = req.projectAccess.role
  const isManager = projectRole === 'ADMIN' || projectRole === 'LEAD'
  const isCreator = sameId(task.createdBy, req.user._id)

  if (!isManager && !isCreator) {
    return fail(res, StatusCodes.FORBIDDEN, 'Bạn không có quyền xóa task này')
  }

  card.tasks.pull(taskId)
  await card.save()
  return respondWithCard(res, card._id, projectId)
})

// POST /projects/:id/board/cards/:cardId/comments
// Quyền: ADMIN, LEAD (PM), hoặc thành viên được assign vào thẻ
const createCardComment = handle(async (req, res) => {
  const { cardId } = req.params
  if (!mongoose.isValidObjectId(cardId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thẻ công việc')
  }

  const projectId = req.projectAccess.projectId
  const card = await Card.findOne({ _id: cardId, projectId }).select('assignees').lean()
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
    projectId,
    cardId: card._id,
    authorId: req.user._id,
    authorProjectRole: req.projectAccess.role,
    content,
  })

  await comment.populate('authorId', USER_SELECT)

  return res.status(StatusCodes.CREATED).json({
    success: true,
    data: serializeComment(comment),
  })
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