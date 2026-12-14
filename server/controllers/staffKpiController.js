import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Board from '#models/Board.js'
import Card from '#models/Card.js'
import CardComment from '#models/CardComment.js'
import Project from '#models/Project.js'
import StaffPresence from '#models/StaffPresence.js'
import User from '#models/User.js'
import { fail } from '#utils/response.js'
import {
  STAFF_INACTIVITY_TIMEOUT_MS,
  resolvePresencePeriod,
} from '#utils/staffPresence.js'
import { buildKpiWorkbook } from '#utils/kpiReport.js'
import {
  DAY,
  MAX_RANGE_DAYS,
  buildDevKpi,
  buildPmKpi,
  summarizeIntervals,
} from '#utils/staffKpi.js'

const STAFF_ROLES = ['pm', 'dev']

const uniqueIds = (values) => [...new Set(values.map(String))]

// Cột hoàn thành của các bảng, để loại thẻ nằm ở cột Xong nhưng chưa có mốc completedAt (dữ liệu cũ chưa backfill)
const loadDoneColumnIds = async (boardIds) => {
  if (boardIds.length === 0) return new Set()
  const boards = await Board.find({ _id: { $in: boardIds } })
    .select('columns')
    .lean()
  const ids = new Set()
  for (const board of boards) {
    for (const column of board.columns || []) {
      if (column.isDone) ids.add(String(column._id))
    }
  }
  return ids
}

const loadPresenceIntervals = async (userId, from, to, now) => {
  const threshold = new Date(from.getTime() - STAFF_INACTIVITY_TIMEOUT_MS)
  const periods = await StaffPresence.find({
    userId,
    startedAt: { $lt: to },
    $or: [{ endedAt: { $gte: from } }, { endedAt: null, lastActivityAt: { $gte: threshold } }],
  })
    .sort({ startedAt: 1 })
    .limit(5000)
    .lean()

  return periods.map((period) => ({
    start: period.startedAt,
    end: resolvePresencePeriod(period, now).endedAt,
  }))
}

const loadDevKpi = async (userId, from, to, now) => {
  const uid = String(userId)
  const inRange = { $gte: from, $lt: to }
  const taskCredited = (task) =>
    String(task.assigneeId ?? '') === uid || (!task.assigneeId && String(task.completedBy ?? '') === uid)

  const [doneRaw, openRaw, taskCardsRaw, comments, intervals] = await Promise.all([
    Card.find({ completedAssignees: userId, completedAt: inRange })
      .select('projectId estimate deadline completedAt createdAt completedAssignees')
      .lean(),
    Card.find({ assignees: userId, completedAt: null })
      .select('projectId boardId columnId deadline assignees tasks')
      .lean(),
    Card.find({
      tasks: {
        $elemMatch: {
          isDone: true,
          completedAt: inRange,
          $or: [{ assigneeId: userId }, { assigneeId: null, completedBy: userId }],
        },
      },
    })
      .select('projectId tasks')
      .lean(),
    CardComment.countDocuments({ authorId: userId, createdAt: inRange }),
    loadPresenceIntervals(userId, from, to, now),
  ])

  // Chỉ tính thẻ của dự án chưa bị lưu trữ; thẻ đang mở chỉ tính ở dự án đang hoạt động
  const projectIds = uniqueIds([...doneRaw, ...openRaw, ...taskCardsRaw].map((c) => c.projectId))
  const projects = await Project.find({ _id: { $in: projectIds }, archivedAt: null })
    .select('status')
    .lean()
  const statusById = new Map(projects.map((p) => [String(p._id), p.status]))

  const doneColumnIds = await loadDoneColumnIds(uniqueIds(openRaw.map((c) => c.boardId)))
  const doneCards = doneRaw.filter((c) => statusById.has(String(c.projectId)))
  const openCards = openRaw.filter(
    (c) =>
      statusById.get(String(c.projectId)) === 'ACTIVE' && !doneColumnIds.has(String(c.columnId))
  )

  let tasksDone = 0
  for (const card of taskCardsRaw) {
    if (!statusById.has(String(card.projectId))) continue
    for (const task of card.tasks || []) {
      if (
        task.isDone &&
        task.completedAt &&
        task.completedAt >= from &&
        task.completedAt < to &&
        taskCredited(task)
      ) {
        tasksDone += 1
      }
    }
  }

  let openTasks = 0
  for (const card of openCards) {
    for (const task of card.tasks || []) {
      if (!task.isDone && String(task.assigneeId ?? '') === uid) openTasks += 1
    }
  }

  return buildDevKpi({
    from,
    to,
    now,
    doneCards,
    openCards,
    tasksDone,
    openTasks,
    comments,
    presence: summarizeIntervals(intervals, from, to, now),
  })
}

const loadPmKpi = async (userId, from, to, now) => {
  const inRange = { $gte: from, $lt: to }

  const projects = await Project.find({ leadId: userId, archivedAt: null })
    .select(
      'status deadline completedAt createdAt statusHistory financialEvents.eventType financialEvents.occurredAt'
    )
    .lean()
  const allIds = projects.map((p) => p._id)
  const activeIds = projects.filter((p) => p.status === 'ACTIVE').map((p) => p._id)

  const [cards, teamCardsDone, teamTaskCards] = await Promise.all([
    Card.find({ projectId: { $in: activeIds } })
      .select('boardId columnId estimate deadline assignees completedAt updatedAt')
      .lean(),
    Card.countDocuments({ projectId: { $in: allIds }, completedAt: inRange }),
    Card.find({ projectId: { $in: allIds }, 'tasks.completedAt': inRange })
      .select('tasks.isDone tasks.completedAt')
      .lean(),
  ])

  const doneColumnIds = await loadDoneColumnIds(uniqueIds(cards.map((c) => c.boardId)))
  const isDone = (card) => !!card.completedAt || doneColumnIds.has(String(card.columnId))
  const openCards = cards.filter((card) => !isDone(card))

  let teamTasksDone = 0
  for (const card of teamTaskCards) {
    for (const task of card.tasks || []) {
      if (task.isDone && task.completedAt && task.completedAt >= from && task.completedAt < to) {
        teamTasksDone += 1
      }
    }
  }

  return buildPmKpi({
    from,
    to,
    now,
    projects,
    openCards,
    totalCards: cards.length,
    doneCardsCount: cards.length - openCards.length,
    teamCardsDone,
    teamTasksDone,
  })
}

const RANGE_ERROR = `Khoảng thời gian xem KPI không hợp lệ (tối đa ${MAX_RANGE_DAYS} ngày).`

// Trả về { from, to } hợp lệ từ query, hoặc null
const parseRange = (query) => {
  const from = new Date(String(query.from ?? ''))
  const to = new Date(String(query.to ?? ''))
  if (
    Number.isNaN(from.getTime()) ||
    Number.isNaN(to.getTime()) ||
    from >= to ||
    to.getTime() - from.getTime() > MAX_RANGE_DAYS * DAY
  ) {
    return null
  }
  return { from, to }
}

const computeStaffKpi = async (user, from, to, now) => {
  const result =
    user.role === 'pm'
      ? await loadPmKpi(user._id, from, to, now)
      : await loadDevKpi(user._id, from, to, now)
  return {
    user: {
      _id: user._id,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      isActive: user.isActive,
    },
    role: user.role,
    period: { from, to },
    generatedAt: now,
    ...result,
  }
}

const STAFF_SELECT = '_id username displayName role isActive'

const findStaff = (id) =>
  mongoose.isValidObjectId(id)
    ? User.findOne({ _id: id, role: { $in: STAFF_ROLES } })
        .select(STAFF_SELECT)
        .lean()
    : null

const mapLimit = async (items, limit, fn) => {
  const results = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await fn(items[index])
    }
  })
  await Promise.all(workers)
  return results
}

const sendReport = async (res, items, range, now) => {
  const workbook = buildKpiWorkbook(items, { ...range, generatedAt: now })
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  )
  res.setHeader('Content-Disposition', 'attachment; filename="bao-cao-kpi.xlsx"')
  await workbook.xlsx.write(res)
  res.end()
}

// GET /auth/users/:id/kpi?from=&to=   (chỉ admin)
const getStaffKpi = async (req, res, next) => {
  try {
    const user = await findStaff(req.params.id)
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Mã nhân sự không hợp lệ.')
    }
    if (!user) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy tài khoản nhân sự.')
    const range = parseRange(req.query)
    if (!range) return fail(res, StatusCodes.BAD_REQUEST, RANGE_ERROR)

    const data = await computeStaffKpi(user, range.from, range.to, new Date())
    return res.status(StatusCodes.OK).json({ success: true, data })
  } catch (error) {
    next(error)
  }
}

// GET /auth/me/kpi?from=&to=   (PM / dev xem KPI của chính mình)
const getMyKpi = async (req, res, next) => {
  try {
    const range = parseRange(req.query)
    if (!range) return fail(res, StatusCodes.BAD_REQUEST, RANGE_ERROR)
    const data = await computeStaffKpi(req.user, range.from, range.to, new Date())
    return res.status(StatusCodes.OK).json({ success: true, data })
  } catch (error) {
    next(error)
  }
}

// GET /auth/me/kpi/export?from=&to=   -> .xlsx KPI của chính mình
const exportMyKpi = async (req, res, next) => {
  try {
    const range = parseRange(req.query)
    if (!range) return fail(res, StatusCodes.BAD_REQUEST, RANGE_ERROR)
    const now = new Date()
    const item = await computeStaffKpi(req.user, range.from, range.to, now)
    await sendReport(res, [item], range, now)
  } catch (error) {
    next(error)
  }
}

// GET /auth/users/:id/kpi/export?from=&to=   (admin) -> .xlsx KPI của một nhân sự
const exportStaffKpi = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Mã nhân sự không hợp lệ.')
    }
    const user = await findStaff(req.params.id)
    if (!user) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy tài khoản nhân sự.')
    const range = parseRange(req.query)
    if (!range) return fail(res, StatusCodes.BAD_REQUEST, RANGE_ERROR)
    const now = new Date()
    const item = await computeStaffKpi(user, range.from, range.to, now)
    await sendReport(res, [item], range, now)
  } catch (error) {
    next(error)
  }
}

// GET /auth/users/kpi/export?from=&to=   (admin) -> .xlsx KPI của toàn bộ nhân sự đang hoạt động
const exportAllKpi = async (req, res, next) => {
  try {
    const range = parseRange(req.query)
    if (!range) return fail(res, StatusCodes.BAD_REQUEST, RANGE_ERROR)
    const users = await User.find({ role: { $in: STAFF_ROLES }, isActive: true })
      .select(STAFF_SELECT)
      .sort({ displayName: 1 })
      .lean()
    const now = new Date()
    const items = await mapLimit(users, 4, (user) =>
      computeStaffKpi(user, range.from, range.to, now)
    )
    await sendReport(res, items, range, now)
  } catch (error) {
    next(error)
  }
}

export { getStaffKpi, getMyKpi, exportMyKpi, exportStaffKpi, exportAllKpi }