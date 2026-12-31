import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Board from '#models/Board.js'
import Card from '#models/Card.js'
import CardComment from '#models/CardComment.js'
import FinancialEvent from '#models/FinancialEvent.js'
import Project from '#models/Project.js'
import Workspace from '#models/Workspace.js'
import StaffPresence from '#models/StaffPresence.js'
import User from '#models/User.js'
import KpiSnapshot from '#models/KpiSnapshot.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { isAdminUser } from '#domain/financeRules.js'
import { getVnMonthKey, getVnMonthRange } from '#domain/kpiMonth.js'
import { fail, ok } from '#utils/response.js'
import { queryActiveEvents } from '#domain/ledger.js'
import { STAFF_INACTIVITY_TIMEOUT_MS, resolvePresencePeriod } from '#utils/staffPresence.js'
import { buildKpiWorkbook } from '#domain/kpiReport.js'
import {
  DAY,
  MAX_RANGE_DAYS,
  buildDevKpi,
  buildPmKpi,
  summarizeIntervals,
} from '#domain/staffKpi.js'
import { mapLimit } from '#utils/mapLimit.js'
import { STAFF_ROLES } from '#utils/constants.js'
import { asyncHandler } from '#utils/asyncHandler.js'

// KPI hiện chỉ có cho PM và dev. Vai trò kinh doanh chưa có bộ chỉ số nên không đưa vào KPI.
const KPI_ROLES = ['pm', 'dev']
const NO_KPI_MESSAGE = 'Vai trò này chưa có KPI.'

const uniqueIds = (values) => [...new Set(values.map(String))]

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

// Trạng thái các workspace còn hoạt động (chưa lưu trữ) theo id.
// projectStatus = null nghĩa là workspace độc lập (hoặc dự án liên kết đã lưu trữ): luôn được tính.
// Workspace đã lưu trữ không có trong Map.
const loadWorkspaceStates = async (workspaceIds) => {
  const states = new Map()
  if (workspaceIds.length === 0) return states

  const workspaces = await Workspace.find({ _id: { $in: workspaceIds } })
    .select('projectId archivedAt')
    .lean()
  const projectIds = workspaces.map((w) => w.projectId).filter(Boolean)
  const projects =
    projectIds.length > 0
      ? await Project.find({ _id: { $in: projectIds }, archivedAt: null }).select('status').lean()
      : []
  const statusByProject = new Map(projects.map((p) => [String(p._id), p.status]))

  for (const workspace of workspaces) {
    states.set(String(workspace._id), {
      archived: Boolean(workspace.archivedAt),
      projectStatus: workspace.projectId
        ? (statusByProject.get(String(workspace.projectId)) ?? null)
        : null,
    })
  }
  return states
}

// Thẻ đang mở chỉ tính khi workspace độc lập hoặc dự án liên kết đang ACTIVE
const isWorkspaceActive = (state) =>
  !!state && !state.archived && (state.projectStatus === null || state.projectStatus === 'ACTIVE')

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
  const asOf = to < now ? to : now
  const uid = String(userId)
  const inRange = { $gte: from, $lt: to }
  const taskCredited = (task) =>
    String(task.assigneeId ?? '') === uid ||
    (!task.assigneeId && String(task.completedBy ?? '') === uid)

  const [doneRaw, openRaw, taskCardsRaw, comments, intervals] = await Promise.all([
    Card.find({ completedAssignees: userId, completedAt: inRange })
      .setOptions({ withArchived: true })
      .select('workspaceId estimate deadline completedAt createdAt completedAssignees')
      .lean(),
    Card.find({
      assignees: userId,
      createdAt: { $lt: asOf },
      $or: [{ completedAt: null }, { completedAt: { $gte: asOf } }],
    })
      .select('workspaceId boardId columnId deadline assignees tasks')
      .lean(),
    Card.find({
      $or: ['tasks', 'archivedTasks'].map((field) => ({
        [field]: {
          $elemMatch: {
            isDone: true,
            completedAt: inRange,
            $or: [{ assigneeId: userId }, { assigneeId: null, completedBy: userId }],
          },
        },
      })),
    })
      .setOptions({ withArchived: true })
      .select('workspaceId tasks archivedTasks')
      .lean(),
    CardComment.countDocuments({ authorId: userId, createdAt: inRange }),
    loadPresenceIntervals(userId, from, to, now),
  ])

  const workspaceIds = uniqueIds([...doneRaw, ...openRaw, ...taskCardsRaw].map((c) => c.workspaceId))
  const stateById = await loadWorkspaceStates(workspaceIds)

  const doneColumnIds = await loadDoneColumnIds(uniqueIds(openRaw.map((c) => c.boardId)))
  const doneCards = doneRaw.filter((c) => stateById.has(String(c.workspaceId)))
  // Kỳ đã qua: thẻ có completedAt >= asOf thực chất vẫn đang mở tại mốc asOf dù hiện đã nằm ở cột done
  const openCards = openRaw.filter(
    (c) =>
      isWorkspaceActive(stateById.get(String(c.workspaceId))) &&
      (c.completedAt ? c.completedAt >= asOf : !doneColumnIds.has(String(c.columnId)))
  )

  let tasksDone = 0
  for (const card of taskCardsRaw) {
    if (!stateById.has(String(card.workspaceId))) continue
    for (const task of [...(card.tasks || []), ...(card.archivedTasks || [])]) {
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
    now: asOf,
    doneCards,
    openCards,
    tasksDone,
    openTasks,
    comments,
    presence: summarizeIntervals(intervals, from, to, asOf),
  })
}

const loadPmKpi = async (userId, from, to, now) => {
  const asOf = to < now ? to : now
  const inRange = { $gte: from, $lt: to }

  const [allProjects, ledgerEvents] = await Promise.all([
    Project.find({ $or: [{ leadId: userId }, { completedLeadId: userId }], archivedAt: null })
      .select('leadId completedLeadId status deadline completedAt createdAt statusHistory')
      .lean(),
    // Lấy sự kiện của mọi PM có kỳ đáo hạn trong khoảng (dùng $lookup thay vì $nin toàn cục) để nhận ra churn đã được
    // gia hạn muộn dù người gia hạn là PM khác; buildPmKpi chỉ đếm sự kiện thuộc PM này
    queryActiveEvents(
      {
        eventType: { $in: ['RENEWAL', 'CHURN'] },
        $or: [
          { previousEndDate: inRange },
          { previousEndDate: null, occurredAt: inRange }, // dữ liệu cũ chưa có ngày đáo hạn
        ],
      },
      {
        projection: {
          eventType: 1,
          occurredAt: 1,
          previousEndDate: 1,
          serviceItemId: 1,
          'lines.serviceItemId': 1,
          leadId: 1,
        },
      }
    ),
  ])
  // Bảng việc, trạng thái...: dự án đang phụ trách. Hoàn thành: tính cho Kĩ thuật phụ trách lúc hoàn thành.
  const uid = String(userId)
  const projects = allProjects.filter((p) => String(p.leadId) === uid)
  const completedProjects = allProjects.filter((p) => String(p.completedLeadId ?? p.leadId) === uid)
  const activeProjectIds = new Set(
    projects.filter((p) => p.status === 'ACTIVE').map((p) => String(p._id))
  )

  // Thẻ nằm ở workspace; dùng projectLinkHistory để chỉ tính công việc trong khoảng thời gian workspace gắn với dự án của PM
  const projectIds = projects.map((p) => p._id)
  const projectIdSet = new Set(projectIds.map(String))
  const linkedWorkspaces = await Workspace.find({
    $or: [
      { projectId: { $in: projectIds }, archivedAt: null },
      { 'projectLinkHistory.projectId': { $in: projectIds } },
      { projectLinkHistory: { $size: 0 }, projectId: null, formerProjectId: { $in: projectIds } },
    ],
  })
    .select('projectId formerProjectId projectLinkHistory archivedAt createdAt')
    .lean()

  const windowsByWorkspace = new Map()
  const activeIds = []
  for (const ws of linkedWorkspaces) {
    const history = Array.isArray(ws.projectLinkHistory) ? ws.projectLinkHistory : []
    const windows = []
    if (history.length > 0) {
      for (const entry of history) {
        if (projectIdSet.has(String(entry.projectId))) {
          windows.push([entry.linkedAt ? new Date(entry.linkedAt) : null, entry.unlinkedAt ? new Date(entry.unlinkedAt) : null])
        }
      }
    } else if (ws.projectId && projectIdSet.has(String(ws.projectId)) && !ws.archivedAt) {
      windows.push([null, null])
    } else if (!ws.projectId && projectIdSet.has(String(ws.formerProjectId))) {
      windows.push([null, null])
    }
    if (windows.length > 0) {
      windowsByWorkspace.set(String(ws._id), windows)
    }
    if (!ws.archivedAt && ws.projectId && activeProjectIds.has(String(ws.projectId))) {
      activeIds.push(ws._id)
    }
  }
  const allIds = [...windowsByWorkspace.keys()].map((id) => new mongoose.Types.ObjectId(id))
  const inWorkspaceWindows = (workspaceId, date) => {
    const windows = windowsByWorkspace.get(String(workspaceId))
    if (!windows || !date) return false
    const t = new Date(date).getTime()
    return windows.some(([start, end]) => {
      const s = start ? start.getTime() : -Infinity
      const e = end ? end.getTime() : Infinity
      return t >= s && t < e
    })
  }

  const [cards, teamDoneCards, teamTaskCards] = await Promise.all([
    Card.find({ workspaceId: { $in: activeIds }, createdAt: { $lt: asOf } })
      .select('boardId columnId estimate deadline assignees completedAt updatedAt')
      .lean(),
    Card.find({ workspaceId: { $in: allIds }, completedAt: inRange })
      .setOptions({ withArchived: true })
      .select('workspaceId completedAt')
      .lean(),
    Card.find({
      workspaceId: { $in: allIds },
      $or: [{ 'tasks.completedAt': inRange }, { 'archivedTasks.completedAt': inRange }],
    })
      .setOptions({ withArchived: true })
      .select('workspaceId tasks.isDone tasks.completedAt archivedTasks.isDone archivedTasks.completedAt')
      .lean(),
  ])

  const doneColumnIds = await loadDoneColumnIds(uniqueIds(cards.map((c) => c.boardId)))
  const isDone = (card) =>
    card.completedAt ? card.completedAt <= asOf : doneColumnIds.has(String(card.columnId))
  const openCards = cards.filter((card) => !isDone(card))

  const teamCardsDone = teamDoneCards.filter((card) =>
    inWorkspaceWindows(card.workspaceId, card.completedAt)
  ).length

  let teamTasksDone = 0
  for (const card of teamTaskCards) {
    for (const task of [...(card.tasks || []), ...(card.archivedTasks || [])]) {
      if (
        task.isDone &&
        task.completedAt &&
        task.completedAt >= from &&
        task.completedAt < to &&
        inWorkspaceWindows(card.workspaceId, task.completedAt)
      ) {
        teamTasksDone += 1
      }
    }
  }

  return buildPmKpi({
    from,
    to,
    now: asOf,
    projects,
    completedProjects,
    openCards,
    totalCards: cards.length,
    doneCardsCount: cards.length - openCards.length,
    teamCardsDone,
    teamTasksDone,
    ledgerEvents,
    leadId: userId,
  })
}

const RANGE_ERROR = `Khoảng thời gian xem KPI không hợp lệ (tối đa ${MAX_RANGE_DAYS} ngày).`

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

const computeLiveKpi = async (user, from, to, now) => {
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

// Trọn một tháng đã được admin chốt thì trả đúng số đã chốt, còn lại tính trực tiếp
const computeStaffKpi = async (user, from, to, now) => {
  if (getVnMonthKey(from, to)) {
    const snapshot = await KpiSnapshot.findOne({
      userId: user._id,
      from,
      to,
      closedBy: { $ne: null },
    }).lean()
    if (snapshot) {
      const { closedAt, closedByName, reason } = snapshot
      return { ...snapshot.data, closure: { closedAt, closedByName, reason } }
    }
  }
  return computeLiveKpi(user, from, to, now)
}

const STAFF_SELECT = '_id username displayName role isActive'

const findStaff = (id) =>
  mongoose.isValidObjectId(id)
    ? User.findOne({ _id: id, role: { $in: STAFF_ROLES } })
        .select(STAFF_SELECT)
        .lean()
    : null

const sendReport = async (res, items, range, now) => {
  const workbook = buildKpiWorkbook(items, { ...range, generatedAt: now })
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  res.setHeader('Content-Disposition', 'attachment; filename="bao-cao-kpi.xlsx"')
  await workbook.xlsx.write(res)
  res.end()
}

// GET /auth/users/:id/kpi?from=&to=   (chỉ admin)
const getStaffKpi = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Mã nhân sự không hợp lệ.')
  }
  const user = await findStaff(req.params.id)
  if (!user) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy tài khoản nhân sự.')
  if (!KPI_ROLES.includes(user.role)) return fail(res, StatusCodes.BAD_REQUEST, NO_KPI_MESSAGE)
  const range = parseRange(req.query)
  if (!range) return fail(res, StatusCodes.BAD_REQUEST, RANGE_ERROR)

  const data = await computeStaffKpi(user, range.from, range.to, new Date())
  return ok(res, data)
})

// GET /auth/me/kpi?from=&to=   (PM / dev xem KPI của chính mình)
const getMyKpi = asyncHandler(async (req, res) => {
  if (!KPI_ROLES.includes(req.user.role)) return fail(res, StatusCodes.BAD_REQUEST, NO_KPI_MESSAGE)
  const range = parseRange(req.query)
  if (!range) return fail(res, StatusCodes.BAD_REQUEST, RANGE_ERROR)
  const data = await computeStaffKpi(req.user, range.from, range.to, new Date())
  return ok(res, data)
})

// GET /auth/me/kpi/export?from=&to=   -> .xlsx KPI của chính mình
const exportMyKpi = asyncHandler(async (req, res) => {
  if (!KPI_ROLES.includes(req.user.role)) return fail(res, StatusCodes.BAD_REQUEST, NO_KPI_MESSAGE)
  const range = parseRange(req.query)
  if (!range) return fail(res, StatusCodes.BAD_REQUEST, RANGE_ERROR)
  const now = new Date()
  const item = await computeStaffKpi(req.user, range.from, range.to, now)
  await sendReport(res, [item], range, now)
})

// GET /auth/users/:id/kpi/export?from=&to=   (admin) -> .xlsx KPI của một nhân sự
const exportStaffKpi = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Mã nhân sự không hợp lệ.')
  }
  const user = await findStaff(req.params.id)
  if (!user) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy tài khoản nhân sự.')
  if (!KPI_ROLES.includes(user.role)) return fail(res, StatusCodes.BAD_REQUEST, NO_KPI_MESSAGE)
  const range = parseRange(req.query)
  if (!range) return fail(res, StatusCodes.BAD_REQUEST, RANGE_ERROR)
  const now = new Date()
  const item = await computeStaffKpi(user, range.from, range.to, now)
  await sendReport(res, [item], range, now)
})

// GET /auth/users/kpi/export?from=&to=   (admin) -> .xlsx KPI của toàn bộ nhân sự đang hoạt động
const exportAllKpi = asyncHandler(async (req, res) => {
  const range = parseRange(req.query)
  if (!range) return fail(res, StatusCodes.BAD_REQUEST, RANGE_ERROR)
  const users = await User.find({ role: { $in: KPI_ROLES }, isActive: true })
    .select(STAFF_SELECT)
    .sort({ displayName: 1 })
    .lean()
  const now = new Date()
  const items = await mapLimit(users, 4, (user) => computeStaffKpi(user, range.from, range.to, now))
  await sendReport(res, items, range, now)
})

// POST /auth/users/kpi/close   body: { month: 'YYYY-MM', reason? }   (chỉ admin)
// Chốt KPI của toàn bộ PM / dev cho một tháng đã kết thúc; chốt lại (tính lại) bắt buộc có lý do.
const closeKpiMonth = asyncHandler(async (req, res) => {
  if (!isAdminUser(req.user)) {
    return fail(res, StatusCodes.FORBIDDEN, 'Chỉ quản trị viên được chốt KPI.')
  }
  const month = String(req.body?.month ?? '')
  const range = getVnMonthRange(month)
  const now = new Date()
  if (!range) return fail(res, StatusCodes.BAD_REQUEST, 'Tháng không hợp lệ.')
  if (range.to > now) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Chỉ chốt được tháng đã kết thúc.')
  }
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : ''
  const closedIds = await KpiSnapshot.distinct('userId', { ...range, closedBy: { $ne: null } })
  const isRecompute = closedIds.length > 0
  if (isRecompute && !reason) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Tháng này đã chốt, vui lòng nhập lý do tính lại.')
  }

  const inRange = { $gte: range.from, $lt: range.to }
  const presenceThreshold = new Date(range.from.getTime() - STAFF_INACTIVITY_TIMEOUT_MS)
  const [projLeads, projCompletedLeads, doneCardAssignees, doneTaskCards, presenceUsers] =
    await Promise.all([
      Project.distinct('leadId', { archivedAt: null, createdAt: { $lt: range.to }, leadId: { $ne: null } }),
      Project.distinct('completedLeadId', { archivedAt: null, completedAt: inRange, completedLeadId: { $ne: null } }),
      Card.distinct('completedAssignees', { completedAt: inRange }).setOptions({ withArchived: true }),
      Card.find({
        $or: [
          { tasks: { $elemMatch: { isDone: true, completedAt: inRange } } },
          { archivedTasks: { $elemMatch: { isDone: true, completedAt: inRange } } },
        ],
      })
        .setOptions({ withArchived: true })
        .select('tasks.isDone tasks.completedAt tasks.assigneeId tasks.completedBy archivedTasks.isDone archivedTasks.completedAt archivedTasks.assigneeId archivedTasks.completedBy')
        .lean(),
      StaffPresence.distinct('userId', {
        startedAt: { $lt: range.to },
        $or: [
          { endedAt: { $gte: range.from } },
          { endedAt: null, lastActivityAt: { $gte: presenceThreshold } },
        ],
      }),
    ])
  const activityUserIds = new Set(
    [...closedIds, ...projLeads, ...projCompletedLeads, ...doneCardAssignees, ...presenceUsers]
      .filter(Boolean)
      .map(String)
  )
  for (const card of doneTaskCards) {
    for (const task of [...(card.tasks || []), ...(card.archivedTasks || [])]) {
      if (task.isDone && task.completedAt && task.completedAt >= range.from && task.completedAt < range.to) {
        if (task.assigneeId) activityUserIds.add(String(task.assigneeId))
        else if (task.completedBy) activityUserIds.add(String(task.completedBy))
      }
    }
  }
  const includeIds = [...activityUserIds].filter((id) => mongoose.isValidObjectId(id))

  const users = await User.find({
    role: { $in: KPI_ROLES },
    $or: [{ isActive: true }, { _id: { $in: includeIds } }],
  })
    .select(STAFF_SELECT)
    .lean()
  const items = await mapLimit(users, 4, (user) => computeLiveKpi(user, range.from, range.to, now))

  await mongoose.connection.transaction(async (session) => {
    // Kiểm tra lại trong transaction để tránh race 2 request chốt tháng song song lách điều kiện reason
    const currentClosedIds = await KpiSnapshot.distinct('userId', {
      ...range,
      closedBy: { $ne: null },
    }).session(session)
    if (currentClosedIds.length > 0 && !reason) {
      throw Object.assign(new Error('Tháng này đã chốt, vui lòng nhập lý do tính lại.'), {
        statusCode: StatusCodes.CONFLICT,
      })
    }
    const recomputed = currentClosedIds.length > 0
    // Ghi lần lượt: một session của transaction không dùng song song được
    for (const item of items) {
      await KpiSnapshot.updateOne(
        { userId: item.user._id, ...range },
        {
          $set: {
            data: item,
            closedBy: req.user._id,
            closedByName: req.user.displayName || '',
            closedAt: now,
            reason,
          },
        },
        { upsert: true, session }
      )
    }
    await recordAuditLog({
      req,
      session,
      action: recomputed ? 'KPI_MONTH_RECOMPUTE' : 'KPI_MONTH_CLOSE',
      targetType: 'KpiSnapshot',
      targetName: month,
      summary: `${recomputed ? 'Tính lại' : 'Chốt'} KPI tháng ${month} (${items.length} nhân sự)`,
      reason: reason || null,
      details: { month, scores: items.map((i) => ({ name: i.user.displayName, score: i.score })) },
    })
  })

  return ok(res, { month, count: items.length })
})

export { closeKpiMonth, getStaffKpi, getMyKpi, exportMyKpi, exportStaffKpi, exportAllKpi }