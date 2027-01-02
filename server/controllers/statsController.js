import { StatusCodes } from 'http-status-codes'
import FinancialEvent from '#models/FinancialEvent.js'
import Project from '#models/Project.js'
import Service from '#models/Service.js'
import { queryActiveEvents } from '#domain/ledger.js'
import { hasPermission } from '#domain/permissions.js'
import {
  GROUPS,
  GROUP_LABEL,
  MAX_BUCKETS,
  autoGroupBy,
  listBuckets,
  shift,
} from '#domain/statsBuckets.js'
import { buildStaffReviewScopeFilter } from '#modules/review/reviewService.js'
import { buildStaffTicketScopeFilter } from '#modules/ticket/ticketScope.js'
import { aggregateOverviewData } from '#services/statsLedgerAggregator.js'
import {
  loadCustomerCountSnapshot,
  loadInvoiceStats,
  loadPersonalWorkspaceSnapshot,
  loadProjectCountSnapshot,
  loadReviewStats,
  loadTicketStats,
} from '#services/statsOverviewHelpers.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { fail, ok } from '#utils/response.js'
import { DAY_MS, VN_OFFSET_MS } from '#utils/time.js'

const getOverview = asyncHandler(async (req, res) => {
  const now = new Date()
  const to = req.query.to ? new Date(req.query.to) : now
  // Mặc định: 12 tháng gần nhất, tính từ đầu tháng theo giờ Việt Nam
  const vnNow = shift(now)
  const from = req.query.from
    ? new Date(req.query.from)
    : new Date(Date.UTC(vnNow.getUTCFullYear(), vnNow.getUTCMonth() - 11, 1) - VN_OFFSET_MS)
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Khoảng thời gian không hợp lệ')
  }

  const requestedGroup = req.query.groupBy
  if (requestedGroup !== undefined && !GROUPS.includes(requestedGroup)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Cách nhóm số liệu không hợp lệ')
  }
  const groupBy = requestedGroup || autoGroupBy(from, to)
  const bucketKeys = listBuckets(from, to, groupBy)
  if (bucketKeys.length > MAX_BUCKETS) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      `Khoảng thời gian quá dài để nhóm theo ${GROUP_LABEL[groupBy]} (tối đa ${MAX_BUCKETS} cột)`
    )
  }

  // Người có finance.view_all xem tài chính toàn công ty; người khác chỉ xem dự án mình làm lead
  const isFinanceViewAll = hasPermission(req.user, 'finance.view_all')
  const isProjectViewAll = hasPermission(req.user, 'project.view_all')
  const scope = isFinanceViewAll ? {} : { leadId: req.user._id }
  const canViewInvoices = hasPermission(req.user, 'invoice.view')
  const invoiceScope = canViewInvoices ? (isFinanceViewAll ? {} : { leadId: req.user._id }) : null
  const canViewTickets = hasPermission(req.user, 'ticket.view')
  const ticketScope = canViewTickets ? await buildStaffTicketScopeFilter(req.user) : null
  const reviewScope = isProjectViewAll
    ? {}
    : { $or: [{ primaryStaffId: req.user._id }, { supportStaffId: req.user._id }] }
  const sixMonthsAgo = new Date(now.getTime() - 183 * DAY_MS)
  const windowStart = new Date(Math.min(from.getTime(), sixMonthsAgo.getTime()))
  const windowEnd = new Date(Math.max(to.getTime(), now.getTime()))

  const [rawEvents, liveProjects, services, invoiceStats, ticketStats, reviewStats] =
    await Promise.all([
      queryActiveEvents({
        ...scope,
        $or: [
          { occurredAt: { $gte: windowStart, $lte: windowEnd } },
          { previousEndDate: { $gte: from, $lte: to } },
        ],
      }),
      Project.find({ ...scope, archivedAt: null, status: { $nin: ['DRAFT', 'CANCELLED'] } })
        .populate('customerId', 'fullName')
        .populate('serviceItems.serviceId', 'name code')
        .populate('serviceItems.vendorId', 'name')
        .lean(),
      Service.find().lean(),
      loadInvoiceStats(invoiceScope, canViewInvoices, from, to),
      loadTicketStats(ticketScope, canViewTickets, from, to),
      loadReviewStats(reviewScope, from, to),
    ])

  const events = await FinancialEvent.populate(rawEvents, [
    { path: 'customerId', select: 'fullName' },
    { path: 'serviceId', select: 'name code' },
    { path: 'vendorId', select: 'name' },
    { path: 'lines.serviceId', select: 'name code' },
    { path: 'lines.vendorId', select: 'name' },
  ])

  const overview = aggregateOverviewData({
    events,
    liveProjects,
    services,
    bucketKeys,
    groupBy,
    from,
    to,
    now,
    sixMonthsAgo,
    isFinanceViewAll,
  })

  return ok(res, {
    range: { from, to, groupBy },
    scope: isFinanceViewAll ? 'ALL' : 'OWN_PROJECTS',
    note: 'Doanh thu thuần và giá vốn chưa VAT; giảm giá phân bổ theo tỷ trọng hóa đơn.',
    ...overview,
    invoices: invoiceStats,
    tickets: ticketStats,
    reviews: reviewStats,
  })
})

// GET /api/v1/stats/my-overview
// Dành cho mọi tài khoản nội bộ: chỉ trả số liệu theo đúng quyền được cấp, không bao giờ lộ doanh thu/lợi nhuận/MRR.
const getMyOverview = asyncHandler(async (req, res) => {
  const now = new Date()
  const to = req.query.to ? new Date(req.query.to) : now
  const vnNow = shift(now)
  const from = req.query.from
    ? new Date(req.query.from)
    : new Date(Date.UTC(vnNow.getUTCFullYear(), vnNow.getUTCMonth(), 1) - VN_OFFSET_MS)
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Khoảng thời gian không hợp lệ')
  }

  const canViewStats = hasPermission(req.user, 'stats.view')
  const canViewInvoices = hasPermission(req.user, 'invoice.view')
  const canViewTickets = hasPermission(req.user, 'ticket.view')
  const canViewProjects = hasPermission(req.user, 'project.view')
  const canViewCustomers = hasPermission(req.user, 'customer.view')
  const canViewOwnKpi = hasPermission(req.user, 'kpi.view_own')
  const isProjectViewAll = hasPermission(req.user, 'project.view_all')
  const isFinanceViewAll = hasPermission(req.user, 'finance.view_all')
  const isCustomerViewAll = hasPermission(req.user, 'customer.view_all')

  const invoiceScope = canViewInvoices ? (isFinanceViewAll ? {} : { leadId: req.user._id }) : null
  const ticketScope = canViewTickets ? await buildStaffTicketScopeFilter(req.user) : null
  const projectScope = canViewProjects
    ? isProjectViewAll
      ? { archivedAt: null }
      : { leadId: req.user._id, archivedAt: null }
    : null
  const customerScope = canViewCustomers
    ? isCustomerViewAll
      ? {}
      : { supportStaffIds: req.user._id }
    : null
  const reviewScope = buildStaffReviewScopeFilter(req.user)

  const [workspace, tickets, invoices, projects, customers, reviews] = await Promise.all([
    loadPersonalWorkspaceSnapshot(req.user._id, now),
    loadTicketStats(ticketScope, canViewTickets, from, to),
    loadInvoiceStats(invoiceScope, canViewInvoices, from, to),
    loadProjectCountSnapshot(projectScope, canViewProjects, now),
    loadCustomerCountSnapshot(customerScope, canViewCustomers),
    loadReviewStats(reviewScope, from, to),
  ])

  return ok(res, {
    range: { from, to },
    capabilities: {
      canViewStats,
      canViewInvoices,
      canViewTickets,
      canViewProjects,
      canViewCustomers,
      canViewOwnKpi,
    },
    workspace,
    tickets,
    invoices,
    projects,
    customers,
    reviews,
  })
})

export { getOverview, getMyOverview }
