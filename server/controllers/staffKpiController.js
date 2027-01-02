import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import AuditLog from '#models/AuditLog.js'
import Board from '#models/Board.js'
import Card from '#models/Card.js'
import CardComment from '#models/CardComment.js'
import Customer from '#models/Customer.js'
import Invoice from '#models/Invoice.js'
import InvoiceAdjustment from '#models/InvoiceAdjustment.js'
import InvoiceSettlement from '#models/InvoiceSettlement.js'
import KpiConfig from '#models/KpiConfig.js'
import KpiSnapshot from '#models/KpiSnapshot.js'
import Project from '#models/Project.js'
import StaffPresence from '#models/StaffPresence.js'
import User from '#models/User.js'
import Workspace from '#models/Workspace.js'
import WorkspaceMember from '#models/WorkspaceMember.js'
import Ticket from '#modules/ticket/Ticket.js'
import TicketMessage from '#modules/ticket/TicketMessage.js'
import CustomerReview from '#modules/review/CustomerReview.js'
import { buildStaffTicketScopeFilter } from '#modules/ticket/ticketScope.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { isAdminUser } from '#domain/financeRules.js'
import { computeInvoiceBalance } from '#domain/invoiceBalance.js'
import {
  KPI_SECTION_CATALOG,
  KPI_TARGET_LIMITS,
  resolveKpiConfig,
  validateKpiConfigPayload,
} from '#domain/kpiConfig.js'
import { getVnMonthKey, getVnMonthRange } from '#domain/kpiMonth.js'
import { buildKpiWorkbook } from '#domain/kpiReport.js'
import { queryActiveEvents } from '#domain/ledger.js'
import { getEffectivePermissions, hasPermission } from '#domain/permissions.js'
import {
  DAY,
  MAX_RANGE_DAYS,
  buildAttendanceSection,
  buildCustomerSection,
  buildExecutionSection,
  buildInvoiceSection,
  buildProjectSection,
  buildSatisfactionSection,
  buildTicketSection,
  buildWorkspaceSection,
  combineModularKpi,
  summarizeIntervalsWithThreshold,
} from '#domain/staffKpi.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { STAFF_ROLES } from '#utils/constants.js'
import { mapLimit } from '#utils/mapLimit.js'
import { fail, ok } from '#utils/response.js'
import { STAFF_INACTIVITY_TIMEOUT_MS, resolvePresencePeriod } from '#utils/staffPresence.js'

const STAFF_SELECT = '_id username displayName role isActive permissions'
const ACTIVE_TICKET_STATUSES = ['OPEN', 'IN_REVIEW', 'NEEDS_INFO', 'APPROVED']

const uniqueIds = (values) => [...new Set(values.map(String))]

const loadKpiConfig = async () => {
  const doc = await KpiConfig.findOne({ key: 'default' }).lean()
  return {
    doc,
    ...resolveKpiConfig(doc),
  }
}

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

const loadExecutionData = async (userId, from, to, asOf) => {
  const uid = String(userId)
  const inRange = { $gte: from, $lt: to }
  const taskCredited = (task) =>
    String(task.assigneeId ?? '') === uid ||
    (!task.assigneeId && String(task.completedBy ?? '') === uid)

  const [doneRaw, openRaw, taskCardsRaw, comments] = await Promise.all([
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
  ])

  const workspaceIds = uniqueIds([...doneRaw, ...openRaw, ...taskCardsRaw].map((c) => c.workspaceId))
  const [stateById, doneColumnIds] = await Promise.all([
    loadWorkspaceStates(workspaceIds),
    loadDoneColumnIds(uniqueIds(openRaw.map((c) => c.boardId))),
  ])

  const doneCards = doneRaw.filter((c) => stateById.has(String(c.workspaceId)))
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

  return { doneCards, openCards, tasksDone, openTasks, comments }
}

const loadWorkspaceData = async (userId, projectIds, activeProjectIds, from, to, asOf) => {
  const inRange = { $gte: from, $lt: to }
  const projectIdSet = new Set(projectIds.map(String))
  const memberLeadWsIds = await WorkspaceMember.distinct('workspaceId', {
    userId,
    role: 'LEAD',
  })

  const wsQueryOr = [
    { projectId: null, createdBy: userId, archivedAt: null },
    ...(memberLeadWsIds.length > 0 ? [{ _id: { $in: memberLeadWsIds }, archivedAt: null }] : []),
  ]
  if (projectIds.length > 0) {
    wsQueryOr.push(
      { projectId: { $in: projectIds }, archivedAt: null },
      { 'projectLinkHistory.projectId': { $in: projectIds } },
      { projectLinkHistory: { $size: 0 }, projectId: null, formerProjectId: { $in: projectIds } }
    )
  }

  const workspaces = await Workspace.find({ $or: wsQueryOr })
    .select('projectId formerProjectId projectLinkHistory archivedAt createdAt createdBy')
    .lean()

  const windowsByWorkspace = new Map()
  const activeWsIds = []
  const managedWsIds = new Set()
  const memberLeadSet = new Set(memberLeadWsIds.map(String))

  for (const ws of workspaces) {
    const wsIdStr = String(ws._id)
    const isStandaloneOwner =
      !ws.projectId &&
      !ws.archivedAt &&
      (String(ws.createdBy ?? '') === String(userId) || memberLeadSet.has(wsIdStr))

    const history = Array.isArray(ws.projectLinkHistory) ? ws.projectLinkHistory : []
    const windows = []
    if (isStandaloneOwner) {
      windows.push([null, null])
      activeWsIds.push(ws._id)
      managedWsIds.add(wsIdStr)
    } else if (history.length > 0) {
      for (const entry of history) {
        if (projectIdSet.has(String(entry.projectId))) {
          windows.push([
            entry.linkedAt ? new Date(entry.linkedAt) : null,
            entry.unlinkedAt ? new Date(entry.unlinkedAt) : null,
          ])
        }
      }
    } else if (ws.projectId && projectIdSet.has(String(ws.projectId)) && !ws.archivedAt) {
      windows.push([null, null])
    } else if (!ws.projectId && projectIdSet.has(String(ws.formerProjectId))) {
      windows.push([null, null])
    }

    if (windows.length > 0 && !windowsByWorkspace.has(wsIdStr)) {
      windowsByWorkspace.set(wsIdStr, windows)
    }
    if (
      !isStandaloneOwner &&
      !ws.archivedAt &&
      ws.projectId &&
      activeProjectIds.has(String(ws.projectId))
    ) {
      activeWsIds.push(ws._id)
      managedWsIds.add(wsIdStr)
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
    activeWsIds.length > 0
      ? Card.find({ workspaceId: { $in: activeWsIds }, createdAt: { $lt: asOf } })
          .select('boardId columnId estimate deadline assignees completedAt updatedAt')
          .lean()
      : Promise.resolve([]),
    allIds.length > 0
      ? Card.find({ workspaceId: { $in: allIds }, completedAt: inRange })
          .setOptions({ withArchived: true })
          .select('workspaceId completedAt')
          .lean()
      : Promise.resolve([]),
    allIds.length > 0
      ? Card.find({
          workspaceId: { $in: allIds },
          $or: [{ 'tasks.completedAt': inRange }, { 'archivedTasks.completedAt': inRange }],
        })
          .setOptions({ withArchived: true })
          .select(
            'workspaceId tasks.isDone tasks.completedAt archivedTasks.isDone archivedTasks.completedAt'
          )
          .lean()
      : Promise.resolve([]),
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

  return {
    workspaceCount: managedWsIds.size,
    openCards,
    totalCards: cards.length,
    doneCardsCount: cards.length - openCards.length,
    teamCardsDone,
    teamTasksDone,
  }
}

const loadProjectData = async (userId, from, to) => {
  const inRange = { $gte: from, $lt: to }
  const [allProjects, ledgerEvents] = await Promise.all([
    Project.find({ $or: [{ leadId: userId }, { completedLeadId: userId }], archivedAt: null })
      .select('leadId completedLeadId status deadline completedAt createdAt statusHistory')
      .lean(),
    queryActiveEvents(
      {
        eventType: { $in: ['RENEWAL', 'CHURN'] },
        $or: [{ previousEndDate: inRange }, { previousEndDate: null, occurredAt: inRange }],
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
  const uid = String(userId)
  const projects = allProjects.filter((p) => String(p.leadId) === uid)
  const completedProjects = allProjects.filter((p) => String(p.completedLeadId ?? p.leadId) === uid)
  const activeProjectIds = new Set(
    projects.filter((p) => p.status === 'ACTIVE').map((p) => String(p._id))
  )
  return { projects, completedProjects, activeProjectIds, ledgerEvents }
}

const loadTicketData = async (user, from, to, asOf, staleTicketDays) => {
  const inRange = { $gte: from, $lt: to }
  const staleBefore = new Date(asOf.getTime() - staleTicketDays * DAY)
  const ticketScope = await buildStaffTicketScopeFilter(user)

  const [
    openInScope,
    staleInScope,
    reviewedByMe,
    completedByMe,
    resolvedByMe,
    rejectedByMe,
    messagesByMe,
  ] = await Promise.all([
    Ticket.countDocuments({ ...ticketScope, status: { $in: ACTIVE_TICKET_STATUSES } }),
    Ticket.countDocuments({
      ...ticketScope,
      status: { $in: ACTIVE_TICKET_STATUSES },
      lastActivityAt: { $lt: staleBefore },
    }),
    Ticket.countDocuments({ reviewedBy: user._id, reviewedAt: inRange }),
    Ticket.countDocuments({ completedBy: user._id, completedAt: inRange }),
    Ticket.countDocuments({
      $or: [
        { reviewedBy: user._id, reviewedAt: inRange },
        { completedBy: user._id, completedAt: inRange },
      ],
    }),
    Ticket.countDocuments({ reviewedBy: user._id, reviewedAt: inRange, status: 'REJECTED' }),
    TicketMessage.countDocuments({
      authorType: 'user',
      authorUserId: user._id,
      createdAt: inRange,
    }),
  ])

  return {
    openInScope,
    staleInScope,
    reviewedByMe,
    completedByMe,
    resolvedByMe,
    rejectedByMe,
    messagesByMe,
  }
}

const loadInvoiceData = async (
  user,
  isFinanceViewAll,
  canVerifyPayments,
  from,
  to,
  asOf,
  staleTicketDays
) => {
  const inRange = { $gte: from, $lt: to }
  const staleBefore = new Date(asOf.getTime() - staleTicketDays * DAY)
  const invoiceScope = isFinanceViewAll ? {} : { leadId: user._id }
  const paymentTicketScope = isFinanceViewAll
    ? { type: 'INVOICE_PAYMENT' }
    : await (async () => {
        const invIds = await Invoice.distinct('_id', invoiceScope)
        if (invIds.length === 0) return { _id: { $in: [] } }
        return {
          type: 'INVOICE_PAYMENT',
          'payload.invoiceId': { $in: invIds.map(String) },
        }
      })()

  const [invoiceDocs, paymentTicketsOpen, paymentTicketsStale, paymentTicketsReviewedByMe] =
    await Promise.all([
      Invoice.find({
        ...invoiceScope,
        paymentStatus: { $in: ['PAID', 'UNPAID', 'DRAFT'] },
      })
        .select('_id issuedAt total paymentStatus')
        .lean(),
      Ticket.countDocuments({
        ...paymentTicketScope,
        status: { $in: ACTIVE_TICKET_STATUSES },
      }),
      Ticket.countDocuments({
        ...paymentTicketScope,
        status: { $in: ACTIVE_TICKET_STATUSES },
        lastActivityAt: { $lt: staleBefore },
      }),
      canVerifyPayments
        ? Ticket.countDocuments({
            type: 'INVOICE_PAYMENT',
            $or: [
              { reviewedBy: user._id, reviewedAt: inRange },
              { completedBy: user._id, completedAt: inRange },
            ],
          })
        : Promise.resolve(0),
    ])

  const paidIds = invoiceDocs.filter((inv) => inv.paymentStatus === 'PAID').map((inv) => inv._id)
  const [invAdjustments, invSettlements] = paidIds.length
    ? await Promise.all([
        InvoiceAdjustment.find({ invoiceId: { $in: paidIds } })
          .select('invoiceId issuedAt after.total delta.total')
          .lean(),
        InvoiceSettlement.find({ invoiceId: { $in: paidIds } })
          .select('invoiceId amount')
          .lean(),
      ])
    : [[], []]

  const groupByInv = (docs) => {
    const map = new Map()
    for (const doc of docs) {
      const k = String(doc.invoiceId)
      const list = map.get(k)
      if (list) list.push(doc)
      else map.set(k, [doc])
    }
    return map
  }
  const adjByInv = groupByInv(invAdjustments)
  const settByInv = groupByInv(invSettlements)

  let paidCount = 0
  let paidAmount = 0
  let collectibleCount = 0
  let collectibleAmount = 0
  let outstandingCount = 0
  let outstandingAmount = 0

  for (const inv of invoiceDocs) {
    const invTotal = Number(inv.total ?? 0)
    const issuedAt = inv.issuedAt ? new Date(inv.issuedAt) : null
    const inPeriodFlag = Boolean(issuedAt && issuedAt >= from && issuedAt < to)

    if (inv.paymentStatus === 'PAID') {
      const key = String(inv._id)
      const adjs = adjByInv.get(key) || []
      const setts = settByInv.get(key) || []
      const ordered = [...adjs].sort(
        (a, b) =>
          new Date(a.issuedAt) - new Date(b.issuedAt) || String(a._id).localeCompare(String(b._id))
      )
      const latestTotal = ordered.length ? Number(ordered[ordered.length - 1].after?.total ?? 0) : invTotal
      const balance = computeInvoiceBalance({ invoice: inv, adjustments: adjs, settlements: setts }) ?? 0
      const collected = latestTotal - balance

      if (balance > 0) {
        outstandingCount += 1
        outstandingAmount += balance
      }
      if (inPeriodFlag) {
        paidCount += 1
        paidAmount += collected
        collectibleCount += 1
        collectibleAmount += latestTotal
      }
    } else {
      outstandingCount += 1
      outstandingAmount += invTotal
      if (inPeriodFlag) {
        collectibleCount += 1
        collectibleAmount += invTotal
      }
    }
  }

  return {
    canVerifyPayments,
    paidCount,
    paidAmount: Math.round(paidAmount),
    collectibleCount,
    collectibleAmount: Math.round(collectibleAmount),
    outstandingCount,
    outstandingAmount: Math.round(outstandingAmount),
    paymentTicketsOpen,
    paymentTicketsStale,
    paymentTicketsReviewedByMe,
  }
}

const loadCustomerData = async (userId, from, to) => {
  const inRange = { $gte: from, $lt: to }
  const [assignedCustomers, activePortalCustomers, newCustomersInPeriod, portalAccountsProvisioned] =
    await Promise.all([
      Customer.countDocuments({ supportStaffIds: userId }),
      Customer.countDocuments({ supportStaffIds: userId, portalEnabled: true }),
      AuditLog.countDocuments({
        action: 'CUSTOMER_CREATE',
        actorId: userId,
        outcome: 'success',
        occurredAt: inRange,
      }),
      AuditLog.countDocuments({
        action: 'CUSTOMER_PORTAL_GRANT',
        actorId: userId,
        outcome: 'success',
        occurredAt: inRange,
      }),
    ])
  return {
    assignedCustomers,
    activePortalCustomers,
    newCustomersInPeriod,
    portalAccountsProvisioned,
  }
}

const loadSatisfactionData = async (userId, from, to) => {
  const uid = String(userId)
  const reviews = await CustomerReview.find({
    createdAt: { $gte: from, $lt: to },
    $or: [{ primaryStaffId: userId }, { supportStaffId: userId }],
  })
    .select('primaryStaffId supportStaffId staffRating supportStaffRating resultRating flaggedLow')
    .lean()

  const ratings = []
  let lowCount = 0
  for (const review of reviews) {
    let score = null
    if (String(review.primaryStaffId ?? '') === uid && typeof review.staffRating === 'number') {
      score = review.staffRating
    } else if (
      String(review.supportStaffId ?? '') === uid &&
      typeof review.supportStaffRating === 'number'
    ) {
      score = review.supportStaffRating
    } else if (String(review.primaryStaffId ?? '') === uid && typeof review.resultRating === 'number') {
      score = review.resultRating
    }
    if (score !== null) {
      ratings.push(score)
      if (score <= 2) lowCount += 1
    }
  }
  const avgStars = ratings.length > 0 ? ratings.reduce((sum, r) => sum + r, 0) / ratings.length : null
  return {
    reviewCount: ratings.length,
    avgStars,
    lowCount,
  }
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

const computeLiveKpi = async (user, from, to, now, configOverride = null) => {
  const asOf = to < now ? to : now
  const config = configOverride ?? (await loadKpiConfig())
  const { weights, targets } = config
  const perms = new Set(getEffectivePermissions(user))
  const has = (key) => perms.has(key)

  const wantsAttendance = has('presence.track')
  const wantsWorkspace = has('workspace.manage') || has('workspace.access_all')
  const wantsProject = has('project.lead') || has('project.manage')
  const wantsTicket =
    has('ticket.manage') || has('ticket.approve_service') || has('ticket.approve_profile')
  const wantsInvoice = has('invoice.view') || has('invoice.update_payment')
  const canVerifyPayments = has('invoice.update_payment')
  const wantsCustomer = has('customer.manage') || has('customer.account_manage')
  const explicitlyWantsExecution = has('project.view')

  const [executionData, intervals, projectData, ticketData, invoiceData, customerData, satisfactionData] =
    await Promise.all([
      loadExecutionData(user._id, from, to, asOf),
      wantsAttendance ? loadPresenceIntervals(user._id, from, to, now) : Promise.resolve([]),
      wantsProject || wantsWorkspace ? loadProjectData(user._id, from, to) : Promise.resolve(null),
      wantsTicket
        ? loadTicketData(user, from, to, asOf, targets.staleTicketDays)
        : Promise.resolve(null),
      wantsInvoice
        ? loadInvoiceData(
            user,
            has('finance.view_all'),
            canVerifyPayments,
            from,
            to,
            asOf,
            targets.staleTicketDays
          )
        : Promise.resolve(null),
      wantsCustomer ? loadCustomerData(user._id, from, to) : Promise.resolve(null),
      loadSatisfactionData(user._id, from, to),
    ])

  const wantsSatisfaction =
    wantsProject || wantsTicket || wantsCustomer || satisfactionData.reviewCount > 0

  const hasExecutionActivity =
    executionData.doneCards.length > 0 ||
    executionData.openCards.length > 0 ||
    executionData.tasksDone > 0 ||
    executionData.openTasks > 0
  const includeExecution = explicitlyWantsExecution || hasExecutionActivity

  const sections = []
  if (includeExecution) {
    sections.push(
      buildExecutionSection({
        from,
        to,
        now: asOf,
        ...executionData,
        weights,
        targets,
      })
    )
  }
  if (wantsAttendance) {
    const minActiveMs = targets.activeDayMinMinutes * 60 * 1000
    sections.push(
      buildAttendanceSection({
        from,
        to,
        now: asOf,
        presence: summarizeIntervalsWithThreshold(intervals, from, to, asOf, minActiveMs),
        weights,
        targets,
      })
    )
  }
  if (wantsWorkspace) {
    const wsData = await loadWorkspaceData(
      user._id,
      (projectData?.projects || []).map((p) => p._id),
      projectData?.activeProjectIds || new Set(),
      from,
      to,
      asOf
    )
    sections.push(
      buildWorkspaceSection({
        now: asOf,
        ...wsData,
        weights,
        targets,
      })
    )
  }
  if (wantsProject && projectData) {
    sections.push(
      buildProjectSection({
        from,
        to,
        projects: projectData.projects,
        completedProjects: projectData.completedProjects,
        ledgerEvents: projectData.ledgerEvents,
        leadId: user._id,
        weights,
      })
    )
  }
  if (wantsTicket && ticketData) {
    sections.push(
      buildTicketSection({
        ...ticketData,
        weights,
        targets,
      })
    )
  }
  if (wantsInvoice && invoiceData) {
    sections.push(
      buildInvoiceSection({
        ...invoiceData,
        weights,
        targets,
      })
    )
  }
  if (wantsCustomer && customerData) {
    sections.push(
      buildCustomerSection({
        ...customerData,
        weights,
      })
    )
  }
  if (wantsSatisfaction) {
    sections.push(
      buildSatisfactionSection({
        ...satisfactionData,
        weights,
        targets,
      })
    )
  }

  const combined = combineModularKpi(sections)
  return {
    schemaVersion: 2,
    user: {
      _id: user._id,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      isActive: user.isActive,
      permissions: [...perms],
    },
    role: user.role,
    period: { from, to },
    generatedAt: now,
    weights,
    targets,
    ...combined,
  }
}

const computeStaffKpi = async (user, from, to, now, configOverride = null) => {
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
  return computeLiveKpi(user, from, to, now, configOverride)
}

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

// GET /auth/kpi-config   (người có kpi.view_all xem cấu hình trọng số & danh mục 8 nhóm KPI)
const getKpiConfig = asyncHandler(async (req, res) => {
  const { doc, weights, targets } = await loadKpiConfig()
  return ok(res, {
    weights,
    targets,
    catalog: KPI_SECTION_CATALOG,
    targetLimits: KPI_TARGET_LIMITS,
    updatedAt: doc?.updatedAt ?? null,
    updatedByName: doc?.updatedByName || '',
  })
})

// PUT /auth/kpi-config   (chỉ admin chỉnh trọng số / ngưỡng chấm điểm KPI toàn hệ thống)
const updateKpiConfig = asyncHandler(async (req, res) => {
  if (!isAdminUser(req.user)) {
    return fail(res, StatusCodes.FORBIDDEN, 'Chỉ quản trị viên được chỉnh trọng số KPI.')
  }
  const parsed = validateKpiConfigPayload(req.body)
  if (parsed.error) return fail(res, StatusCodes.BAD_REQUEST, parsed.error)

  const previous = await loadKpiConfig()
  const updated = await KpiConfig.findOneAndUpdate(
    { key: 'default' },
    {
      $set: {
        weights: parsed.weights,
        targets: parsed.targets,
        updatedBy: req.user._id,
        updatedByName: req.user.displayName || req.user.username || '',
      },
    },
    { upsert: true, returnDocument: 'after' }
  ).lean()

  await recordAuditLog({
    req,
    action: 'KPI_CONFIG_UPDATE',
    targetType: 'KpiConfig',
    targetId: updated._id,
    targetName: 'Cấu hình trọng số KPI',
    summary: 'Cập nhật trọng số và ngưỡng tính KPI theo module quyền',
    details: {
      before: { weights: previous.weights, targets: previous.targets },
      after: { weights: parsed.weights, targets: parsed.targets },
    },
  })

  return ok(res, {
    weights: parsed.weights,
    targets: parsed.targets,
    catalog: KPI_SECTION_CATALOG,
    targetLimits: KPI_TARGET_LIMITS,
    updatedAt: updated.updatedAt,
    updatedByName: updated.updatedByName,
  })
})

// GET /auth/users/:id/kpi?from=&to=
const getStaffKpi = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Mã nhân sự không hợp lệ.')
  }
  const user = await findStaff(req.params.id)
  if (!user) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy tài khoản nhân sự.')
  const range = parseRange(req.query)
  if (!range) return fail(res, StatusCodes.BAD_REQUEST, RANGE_ERROR)

  const data = await computeStaffKpi(user, range.from, range.to, new Date())
  if (!hasPermission(req.user, 'staff.manage') && data?.user) {
    const { permissions: _permissions, ...safeUser } = data.user
    return ok(res, { ...data, user: safeUser })
  }
  return ok(res, data)
})

// GET /auth/me/kpi?from=&to=
const getMyKpi = asyncHandler(async (req, res) => {
  const range = parseRange(req.query)
  if (!range) return fail(res, StatusCodes.BAD_REQUEST, RANGE_ERROR)
  const data = await computeStaffKpi(req.user, range.from, range.to, new Date())
  return ok(res, data)
})

// GET /auth/me/kpi/export?from=&to=
const exportMyKpi = asyncHandler(async (req, res) => {
  const range = parseRange(req.query)
  if (!range) return fail(res, StatusCodes.BAD_REQUEST, RANGE_ERROR)
  const now = new Date()
  const item = await computeStaffKpi(req.user, range.from, range.to, now)
  await sendReport(res, [item], range, now)
})

// GET /auth/users/:id/kpi/export?from=&to=
const exportStaffKpi = asyncHandler(async (req, res) => {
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
})

// GET /auth/users/kpi/export?from=&to=
const exportAllKpi = asyncHandler(async (req, res) => {
  const range = parseRange(req.query)
  if (!range) return fail(res, StatusCodes.BAD_REQUEST, RANGE_ERROR)
  const snapshotUserIds = await KpiSnapshot.distinct('userId', {
    from: { $lt: range.to },
    to: { $gt: range.from },
    closedBy: { $ne: null },
  })
  const [users, config] = await Promise.all([
    User.find({
      role: { $in: STAFF_ROLES },
      $or: [
        { isActive: true },
        ...(snapshotUserIds.length > 0 ? [{ _id: { $in: snapshotUserIds } }] : []),
      ],
    })
      .select(STAFF_SELECT)
      .sort({ displayName: 1 })
      .lean(),
    loadKpiConfig(),
  ])
  const now = new Date()
  const items = await mapLimit(users, 4, (user) =>
    computeStaffKpi(user, range.from, range.to, now, config)
  )
  await sendReport(res, items, range, now)
})

// POST /auth/users/kpi/close   body: { month: 'YYYY-MM', reason? }   (chỉ admin)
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
  const [
    config,
    projLeads,
    projCompletedLeads,
    doneCardAssignees,
    doneTaskCards,
    presenceUsers,
    ticketReviewers,
    ticketCompleters,
    customerActors,
    reviewPrimaryStaff,
    reviewSupportStaff,
  ] = await Promise.all([
    loadKpiConfig(),
    Project.distinct('leadId', { archivedAt: null, createdAt: { $lt: range.to }, leadId: { $ne: null } }),
    Project.distinct('completedLeadId', {
      archivedAt: null,
      completedAt: inRange,
      completedLeadId: { $ne: null },
    }),
    Card.distinct('completedAssignees', { completedAt: inRange }).setOptions({ withArchived: true }),
    Card.find({
      $or: [
        { tasks: { $elemMatch: { isDone: true, completedAt: inRange } } },
        { archivedTasks: { $elemMatch: { isDone: true, completedAt: inRange } } },
      ],
    })
      .setOptions({ withArchived: true })
      .select(
        'tasks.isDone tasks.completedAt tasks.assigneeId tasks.completedBy archivedTasks.isDone archivedTasks.completedAt archivedTasks.assigneeId archivedTasks.completedBy'
      )
      .lean(),
    StaffPresence.distinct('userId', {
      startedAt: { $lt: range.to },
      $or: [
        { endedAt: { $gte: range.from } },
        { endedAt: null, lastActivityAt: { $gte: presenceThreshold } },
      ],
    }),
    Ticket.distinct('reviewedBy', { reviewedAt: inRange, reviewedBy: { $ne: null } }),
    Ticket.distinct('completedBy', { completedAt: inRange, completedBy: { $ne: null } }),
    AuditLog.distinct('actorId', {
      action: { $in: ['CUSTOMER_CREATE', 'CUSTOMER_PORTAL_GRANT'] },
      outcome: 'success',
      occurredAt: inRange,
      actorId: { $ne: null },
    }),
    CustomerReview.distinct('primaryStaffId', {
      createdAt: inRange,
      primaryStaffId: { $ne: null },
    }),
    CustomerReview.distinct('supportStaffId', {
      createdAt: inRange,
      supportStaffId: { $ne: null },
    }),
  ])
  const activityUserIds = new Set(
    [
      ...closedIds,
      ...projLeads,
      ...projCompletedLeads,
      ...doneCardAssignees,
      ...presenceUsers,
      ...ticketReviewers,
      ...ticketCompleters,
      ...customerActors,
      ...reviewPrimaryStaff,
      ...reviewSupportStaff,
    ]
      .filter(Boolean)
      .map(String)
  )
  for (const card of doneTaskCards) {
    for (const task of [...(card.tasks || []), ...(card.archivedTasks || [])]) {
      if (
        task.isDone &&
        task.completedAt &&
        task.completedAt >= range.from &&
        task.completedAt < range.to
      ) {
        if (task.assigneeId) activityUserIds.add(String(task.assigneeId))
        else if (task.completedBy) activityUserIds.add(String(task.completedBy))
      }
    }
  }
  const includeIds = [...activityUserIds].filter((id) => mongoose.isValidObjectId(id))

  const users = await User.find({
    role: { $in: STAFF_ROLES },
    $or: [{ isActive: true }, { _id: { $in: includeIds } }],
  })
    .select(STAFF_SELECT)
    .lean()
  const items = await mapLimit(users, 4, (user) =>
    computeLiveKpi(user, range.from, range.to, now, config)
  )

  await mongoose.connection.transaction(async (session) => {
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
      details: {
        month,
        weights: config.weights,
        scores: items.map((i) => ({ name: i.user.displayName, score: i.score })),
      },
    })
  })

  return ok(res, { month, count: items.length })
})

export {
  closeKpiMonth,
  exportAllKpi,
  exportMyKpi,
  exportStaffKpi,
  getKpiConfig,
  getMyKpi,
  getStaffKpi,
  updateKpiConfig,
}
