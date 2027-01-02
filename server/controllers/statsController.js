import { StatusCodes } from 'http-status-codes'
import Project from '#models/Project.js'
import FinancialEvent from '#models/FinancialEvent.js'
import Invoice from '#models/Invoice.js'
import InvoiceAdjustment from '#models/InvoiceAdjustment.js'
import InvoiceSettlement from '#models/InvoiceSettlement.js'
import { computeInvoiceBalance } from '#domain/invoiceBalance.js'
import Service from '#models/Service.js'
import Ticket from '#modules/ticket/Ticket.js'
import CustomerReview from '#modules/review/CustomerReview.js'
import { buildStaffTicketScopeFilter } from '#modules/ticket/ticketScope.js'
import { buildStaffReviewScopeFilter } from '#modules/review/reviewService.js'
import {
  loadCustomerCountSnapshot,
  loadInvoiceStats,
  loadPersonalWorkspaceSnapshot,
  loadProjectCountSnapshot,
  loadReviewStats,
  loadTicketStats,
} from '#services/statsOverviewHelpers.js'
import { addRecentPackageTransactions } from '#domain/packageStats.js'
import { queryActiveEvents } from '#domain/ledger.js'
import { fail, ok } from '#utils/response.js'
import { DAY_MS, VN_OFFSET_MS } from '#utils/time.js'
import { toIdString } from '#utils/ids.js'
import { buildRenewedDueKeys, retentionOutcome } from '#domain/retention.js'
import { num } from '#utils/numbers.js'
import { pickRenewalPricing } from '#domain/renewalPricing.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { hasPermission } from '#domain/permissions.js'

const round = (v) => Math.round(v)

/* ---------------- Nhóm số liệu theo thời gian ----------------
 * Gom theo giờ Việt Nam (UTC+7, không có giờ mùa hè) để giao dịch lúc 23:30
 * không bị tính sang ngày hôm sau khi server chạy ở múi giờ UTC.
 * "shifted" = Date đã cộng 7 tiếng, đọc bằng các hàm getUTC*. */
const GROUPS = ['hour', 'day', 'week', 'month', 'quarter', 'year']
const GROUP_LABEL = {
  hour: 'giờ',
  day: 'ngày',
  week: 'tuần',
  month: 'tháng',
  quarter: 'quý',
  year: 'năm',
}
const MAX_BUCKETS = 400
const pad = (n) => String(n).padStart(2, '0')
const shift = (d) => new Date(new Date(d).getTime() + VN_OFFSET_MS)

// Đầu bucket chứa thời điểm s (tuần bắt đầu từ thứ Hai)
const floorBucket = (s, group) => {
  const y = s.getUTCFullYear()
  const m = s.getUTCMonth()
  const d = s.getUTCDate()
  switch (group) {
    case 'hour':
      return new Date(Date.UTC(y, m, d, s.getUTCHours()))
    case 'day':
      return new Date(Date.UTC(y, m, d))
    case 'week':
      return new Date(Date.UTC(y, m, d - ((s.getUTCDay() + 6) % 7)))
    case 'month':
      return new Date(Date.UTC(y, m, 1))
    case 'quarter':
      return new Date(Date.UTC(y, Math.floor(m / 3) * 3, 1))
    default:
      return new Date(Date.UTC(y, 0, 1))
  }
}

const nextBucket = (s, group) => {
  const y = s.getUTCFullYear()
  const m = s.getUTCMonth()
  const d = s.getUTCDate()
  switch (group) {
    case 'hour':
      return new Date(s.getTime() + 60 * 60 * 1000)
    case 'day':
      return new Date(Date.UTC(y, m, d + 1))
    case 'week':
      return new Date(Date.UTC(y, m, d + 7))
    case 'month':
      return new Date(Date.UTC(y, m + 1, 1))
    case 'quarter':
      return new Date(Date.UTC(y, m + 3, 1))
    default:
      return new Date(Date.UTC(y + 1, 0, 1))
  }
}

// Khóa của bucket (đầu vào là bucket đã floor): hour 2026-12-08T14, day/week 2026-12-08,
// month 2026-12, quarter 2026-Q4, year 2026
const keyOfBucketStart = (s, group) => {
  const y = s.getUTCFullYear()
  const mo = pad(s.getUTCMonth() + 1)
  const d = pad(s.getUTCDate())
  switch (group) {
    case 'hour':
      return `${y}-${mo}-${d}T${pad(s.getUTCHours())}`
    case 'day':
    case 'week':
      return `${y}-${mo}-${d}`
    case 'month':
      return `${y}-${mo}`
    case 'quarter':
      return `${y}-Q${Math.floor(s.getUTCMonth() / 3) + 1}`
    default:
      return `${y}`
  }
}

const bucketKey = (date, group) => keyOfBucketStart(floorBucket(shift(date), group), group)

// Danh sách bucket liên tục từ `from` đến `to`, kể cả bucket không có giao dịch
const listBuckets = (from, to, group) => {
  const keys = []
  const end = shift(to)
  let cursor = floorBucket(shift(from), group)
  while (cursor <= end && keys.length <= MAX_BUCKETS) {
    keys.push(keyOfBucketStart(cursor, group))
    cursor = nextBucket(cursor, group)
  }
  return keys
}

// Giữ đồng bộ với suggestGroupBy ở frontend (components/Dashboard/dateRange.ts)
const autoGroupBy = (from, to) => {
  const days = (to - from) / DAY_MS
  if (days <= 2) return 'hour'
  if (days <= 45) return 'day'
  if (days <= 100) return 'week'
  if (days <= 3 * 366) return 'month'
  if (days <= 8 * 366) return 'quarter'
  return 'year'
}
const inRange = (d, from, to) => d && new Date(d) >= from && new Date(d) <= to

const bucket = (map, key, init) => {
  if (!map.has(key)) map.set(key, { ...init })
  return map.get(key)
}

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

  // Người có finance.view_all xem tài chính toàn công ty; người khác chỉ xem dự án mình làm lead (không thấy số liệu của người khác)
  const isFinanceViewAll = hasPermission(req.user, 'finance.view_all')
  const isProjectViewAll = hasPermission(req.user, 'project.view_all')
  const scope = isFinanceViewAll ? {} : { leadId: req.user._id }
  const canViewInvoices = hasPermission(req.user, 'invoice.view')
  const invoiceScope = canViewInvoices ? (isFinanceViewAll ? {} : { leadId: req.user._id }) : null
  const canViewTickets = hasPermission(req.user, 'ticket.view')
  const ticketScope = canViewTickets ? await buildStaffTicketScopeFilter(req.user) : null
  const sixMonthsAgo = new Date(now.getTime() - 183 * DAY_MS)
  const windowStart = new Date(Math.min(from.getTime(), sixMonthsAgo.getTime()))
  const windowEnd = new Date(Math.max(to.getTime(), now.getTime()))

  const [rawEvents, liveProjects, services, invoiceDocs, ticketAgg, reviewAgg] = await Promise.all([
    // Doanh thu / giá vốn / retention: hoàn toàn từ sổ cái bất biến (lọc supersedes bằng $lookup thay vì $nin toàn cục)
    queryActiveEvents({
      ...scope,
      $or: [
        { occurredAt: { $gte: windowStart, $lte: windowEnd } }, // kỳ báo cáo + 6 tháng cho top/dead packages
        { previousEndDate: { $gte: from, $lte: to } }, // RENEWAL/CHURN tính theo ngày đến hạn
      ],
    }),
    // MRR / sắp hết hạn / gói đang chạy là trạng thái HIỆN TẠI: loại trừ dự án nháp chưa thu và dự án đã hủy
    Project.find({ ...scope, archivedAt: null, status: { $nin: ['DRAFT', 'CANCELLED'] } })
      .populate('customerId', 'fullName')
      .populate('serviceItems.serviceId', 'name code')
      .populate('serviceItems.vendorId', 'name')
      .lean(),
    Service.find().lean(),
    invoiceScope
      ? Invoice.find(invoiceScope).select('_id paymentStatus total issuedAt').lean()
      : Promise.resolve([]),
    ticketScope
      ? Ticket.aggregate([
          { $match: ticketScope },
          {
            $facet: {
              openNow: [
                { $match: { status: { $in: ['OPEN', 'IN_REVIEW', 'NEEDS_INFO', 'APPROVED'] } } },
                { $group: { _id: '$status', count: { $sum: 1 } } },
              ],
              periodByStatus: [
                { $match: { createdAt: { $gte: from, $lte: to } } },
                { $group: { _id: '$status', count: { $sum: 1 } } },
              ],
              periodByType: [
                { $match: { createdAt: { $gte: from, $lte: to } } },
                { $group: { _id: '$type', count: { $sum: 1 } } },
              ],
            },
          },
        ])
      : Promise.resolve([]),
    CustomerReview.aggregate([
      {
        $match: isProjectViewAll
          ? {}
          : { $or: [{ primaryStaffId: req.user._id }, { supportStaffId: req.user._id }] },
      },
      {
        $facet: {
          inPeriod: [
            { $match: { createdAt: { $gte: from, $lte: to } } },
            {
              $group: {
                _id: null,
                total: { $sum: 1 },
                avgResultRating: { $avg: '$resultRating' },
                avgStaffRating: { $avg: '$staffRating' },
                lowCount: { $sum: { $cond: ['$flaggedLow', 1, 0] } },
              },
            },
          ],
          lowAllTime: [
            { $match: { flaggedLow: true } },
            { $count: 'count' },
          ],
          distributionInPeriod: [
            { $match: { createdAt: { $gte: from, $lte: to } } },
            { $group: { _id: '$resultRating', count: { $sum: 1 } } },
          ],
          staffDistributionInPeriod: [
            {
              $match: {
                createdAt: { $gte: from, $lte: to },
                staffRating: { $gte: 1, $lte: 5 },
              },
            },
            { $group: { _id: '$staffRating', count: { $sum: 1 } } },
          ],
        },
      },
    ]),
  ])
  const events = await FinancialEvent.populate(rawEvents, [
    { path: 'customerId', select: 'fullName' },
    { path: 'serviceId', select: 'name code' },
    { path: 'vendorId', select: 'name' },
    { path: 'lines.serviceId', select: 'name code' },
    { path: 'lines.vendorId', select: 'name' },
  ])
  const packagesByService = new Map(services.map((svc) => [toIdString(svc._id), svc.packages || []]))
  const liveItems = new Map(
    liveProjects.flatMap((p) => (p.serviceItems || []).map((i) => [toIdString(i._id), i]))
  )

  const emptySlot = () => ({ web: 0, webCost: 0, serviceRevenue: 0, serviceCost: 0 })
  const byBucket = new Map(bucketKeys.map((key) => [key, emptySlot()]))
  const byService = new Map()
  const byVendor = new Map()
  const byCustomer = new Map()
  const recentPackageTransactions = new Map()
  const activePackageProjects = new Map()

  const totals = {
    web: 0,
    webCost: 0,
    serviceRevenue: 0,
    serviceCost: 0,
    discount: 0,
    discountExVat: 0,
    discountVat: 0,
  }
  const retention = { due: 0, renewed: 0, churned: 0 }
  let mrr = 0
  let scheduledChurnMrr = 0
  const upcoming = { d30: 0, d60: 0, d90: 0 }
  const upcomingItems = { d30: [], d60: [], d90: [] }
  const projectsWithServices = { total: 0, withServices: 0 }

  const ensureService = (id, name) =>
    bucket(byService, id, {
      id,
      name: name || 'Không rõ',
      sold: 0,
      renewals: 0,
      revenue: 0,
      cost: 0,
      running: 0,
      mrr: 0,
      due: 0,
      renewed: 0,
      churned: 0,
    })
  const ensureVendor = (id, name) =>
    bucket(byVendor, id, {
      id,
      name: name || 'Không rõ',
      revenue: 0,
      cost: 0,
      due: 0,
      churned: 0,
    })

  // CHURN của kỳ đáo hạn đã được gia hạn lại (muộn) không tính là churn nữa
  const renewedDueKeys = buildRenewedDueKeys(events)
  const dueInRange = (date) => inRange(date, from, to)

  for (const event of events) {
    const customerId = toIdString(event.customerId)
    const customerName = event.customerId?.fullName || event.customerName || 'Không rõ'
    const eventServiceId = toIdString(event.serviceId)
    const eventVendorId = toIdString(event.vendorId)
    const eventService = event.serviceId?.name
    const eventVendor = event.vendorId?.name
    const firstServiceLine = event.lines?.find((line) => line.kind === 'SERVICE')
    const serviceId = eventServiceId || toIdString(firstServiceLine?.serviceId)
    const vendorId = eventVendorId || toIdString(firstServiceLine?.vendorId)
    const eventItem =
      liveItems.get(toIdString(event.serviceItemId)) ||
      liveItems.get(toIdString(firstServiceLine?.serviceItemId))
    const serviceName =
      eventService || firstServiceLine?.serviceId?.name || eventItem?.serviceId?.name
    const vendorName =
      eventVendor || firstServiceLine?.vendorId?.name || eventItem?.vendorId?.name

    if (event.eventType === 'CHURN') {
      if (retentionOutcome(event, renewedDueKeys, dueInRange) === 'churned') {
        retention.due++
        retention.churned++
        if (serviceId) {
          const service = ensureService(serviceId, serviceName)
          service.due++
          service.churned++
        }
        if (vendorId) {
          const vendor = ensureVendor(vendorId, vendorName)
          vendor.due++
          vendor.churned++
        }
      }
      continue
    }

    if (retentionOutcome(event, renewedDueKeys, dueInRange) === 'renewed') {
      retention.due++
      retention.renewed++
      if (serviceId) {
        const service = ensureService(serviceId, serviceName)
        service.due++
        service.renewed++
      }
      if (vendorId) ensureVendor(vendorId, vendorName).due++
    }

    const occurredAt = new Date(event.occurredAt)
    const inPeriod = inRange(occurredAt, from, to)
    addRecentPackageTransactions(event, sixMonthsAgo, now, recentPackageTransactions)
    if (event.eventType === 'SALE' && event.isInitial && inPeriod) {
      projectsWithServices.total++
      const hasServices = (event.lines || []).some((line) => line.kind === 'SERVICE')
      if (hasServices) projectsWithServices.withServices++
    }

    if (!inPeriod) continue

    const customerRow = bucket(byCustomer, customerId, {
      id: customerId,
      name: customerName,
      revenue: 0,
      profit: 0,
      projects: 0,
    })
    if (event.eventType === 'SALE' && event.isInitial) customerRow.projects++

    const slot = bucket(byBucket, bucketKey(occurredAt, groupBy), emptySlot())

    for (const line of event.lines || []) {
      const revenue = num(line.revenue)
      const cost = num(line.cost)
      const discount = num(line.discountGross)
      const discountExVat = num(line.discountExVat)
      const discountVat = num(line.discountVat)
      totals.discount += discount
      totals.discountExVat += discountExVat
      totals.discountVat += discountVat

      customerRow.revenue += revenue
      customerRow.profit += revenue - cost

      if (line.kind === 'WEB') {
        totals.web += revenue
        totals.webCost += cost
        slot.web += revenue
        slot.webCost += cost
        continue
      }

      const lineServiceId = toIdString(line.serviceId)
      const lineVendorId = toIdString(line.vendorId)
      const lineItem = liveItems.get(toIdString(line.serviceItemId))
      const service = ensureService(
        lineServiceId,
        line.serviceId?.name || lineItem?.serviceId?.name
      )
      const vendor = ensureVendor(lineVendorId, line.vendorId?.name || lineItem?.vendorId?.name)
      service.revenue += revenue
      service.cost += cost
      vendor.revenue += revenue
      vendor.cost += cost
      if (event.eventType === 'RENEWAL') service.renewals++
      else if (event.eventType === 'SALE') service.sold++

      totals.serviceRevenue += revenue
      totals.serviceCost += cost
      slot.serviceRevenue += revenue
      slot.serviceCost += cost
    }
  }


  for (const project of liveProjects) {
    for (const item of project.serviceItems || []) {
      const packageId = toIdString(item.packageId)
      if (
        !packageId ||
        !['ACTIVE', 'EXPIRING_SOON'].includes(item.status) ||
        new Date(item.startDate) > now ||
        new Date(item.endDate) <= now
      ) {
        continue
      }
      if (!activePackageProjects.has(packageId)) {
        activePackageProjects.set(packageId, new Set())
      }
      activePackageProjects.get(packageId).add(toIdString(project._id))
    }

    for (const item of project.serviceItems || []) {
      const serviceId = toIdString(item.serviceId)
      const vendorId = toIdString(item.vendorId)
      const service = ensureService(serviceId, item.serviceId?.name)
      if (vendorId) ensureVendor(vendorId, item.vendorId?.name)

      const running =
        ['ACTIVE', 'EXPIRING_SOON'].includes(item.status) &&
        new Date(item.startDate) <= now &&
        new Date(item.endDate) > now
      if (!running) continue

      service.running++
      // Chu kỳ đang chạy: lần gia hạn gần nhất (giá tại thời điểm gia hạn) hoặc chính gói nếu chưa gia hạn.
      // Gói đã gia hạn có thể khác giá gốc nên MRR không được lấy giá gốc của gói.
      const latestRenewal = item.renewals?.[item.renewals.length - 1]
      const cycle = latestRenewal ?? item
      const monthlyMrr = num(cycle.sellingPrice) / (item.durationUnit === 'YEAR' ? 12 : 1)
      if (item.cancelAtEnd) {
        scheduledChurnMrr += monthlyMrr
        continue
      }

      mrr += monthlyMrr
      service.mrr += monthlyMrr
      const days = (new Date(item.endDate) - now) / DAY_MS
      const duration = num(latestRenewal?.duration || item.duration || 1)
      // Dự báo lần gia hạn tới: hệ thống sẽ tính theo giá hiện hành trong danh mục (xem pickRenewalPricing)
      const nextPricing = pickRenewalPricing(item, packagesByService.get(toIdString(item.serviceId)))
      const value = num(nextPricing.sellingPrice) * duration
      const upcomingItem = {
        projectId: toIdString(project._id),
        serviceItemId: toIdString(item._id),
        customerId: toIdString(project.customerId),
        serviceId: toIdString(item.serviceId),
        packageId: toIdString(item.packageId),
        projectName: project.projectName,
        customerName: project.customerId?.fullName || 'Không rõ',
        serviceName: item.serviceId?.name || 'Không rõ',
        packageName: item.packageName || 'Không rõ',
        endDate: item.endDate,
        value,
      }
      if (days <= 30) {
        upcoming.d30 += value
        upcomingItems.d30.push(upcomingItem)
      } else if (days <= 60) {
        upcoming.d60 += value
        upcomingItems.d60.push(upcomingItem)
      } else if (days <= 90) {
        upcoming.d90 += value
        upcomingItems.d90.push(upcomingItem)
      }
    }
  }

  for (const items of Object.values(upcomingItems)) {
    items.sort((a, b) => new Date(a.endDate) - new Date(b.endDate))
  }

  const rate = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null)
  const margin = (revenue, cost) =>
    revenue > 0 ? Math.round(((revenue - cost) / revenue) * 1000) / 10 : null

  const serviceRows = [...byService.values()]
    .map((service) => ({
      ...service,
      revenue: round(service.revenue),
      cost: round(service.cost),
      profit: round(service.revenue - service.cost),
      mrr: round(service.mrr),
      marginPct: margin(service.revenue, service.cost),
      renewalRatePct: rate(service.renewed, service.due),
      churnRatePct: rate(service.churned, service.due),
    }))
    .sort((a, b) => b.revenue - a.revenue)

  const vendorRows = [...byVendor.values()]
    .map((vendor) => ({
      ...vendor,
      revenue: round(vendor.revenue),
      cost: round(vendor.cost),
      profit: round(vendor.revenue - vendor.cost),
      marginPct: margin(vendor.revenue, vendor.cost),
      churnRatePct: rate(vendor.churned, vendor.due),
    }))
    .sort((a, b) => b.revenue - a.revenue)

  const totalRevenue = totals.web + totals.serviceRevenue
  const customerRows = [...byCustomer.values()]
    .map((customer) => ({
      ...customer,
      revenue: round(customer.revenue),
      profit: round(customer.profit),
    }))
    .sort((a, b) => b.revenue - a.revenue)
  const positiveCustomers = customerRows.filter((customer) => customer.revenue > 0)
  const top5Revenue = positiveCustomers
    .slice(0, 5)
    .reduce((sum, customer) => sum + customer.revenue, 0)
  const positiveCustomerTotal = positiveCustomers.reduce(
    (sum, customer) => sum + customer.revenue,
    0
  )

  const timeline = [...byBucket.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, values]) => ({
      key,
      revenue: round(values.web + values.serviceRevenue),
      profit: round(values.web - values.webCost + values.serviceRevenue - values.serviceCost),
    }))

  const topPackages = []
  const deadPackages = []
  for (const service of services) {
    for (const pkg of service.packages || []) {
      const packageId = toIdString(pkg._id)
      const recentTransactions = recentPackageTransactions.get(packageId) || 0
      const packageRow = {
        packageId,
        serviceId: toIdString(service._id),
        serviceName: service.name,
        packageName: pkg.packageName,
        activeProjectCount: activePackageProjects.get(packageId)?.size || 0,
      }
      if (recentTransactions > 0) {
        topPackages.push({ ...packageRow, recentTransactions })
      } else {
        deadPackages.push(packageRow)
      }
    }
  }
  topPackages.sort(
    (a, b) =>
      b.recentTransactions - a.recentTransactions ||
      a.packageName.localeCompare(b.packageName, 'vi')
  )

  const grossProfit = totals.web - totals.webCost + (totals.serviceRevenue - totals.serviceCost)

  const totalRunningServices = serviceRows.reduce((sum, service) => sum + num(service.running), 0)
  const serviceUsage = serviceRows
    .filter((service) => service.running > 0)
    .map((service) => ({
      id: service.id,
      name: service.name,
      running: service.running,
      sharePct: rate(service.running, totalRunningServices),
    }))
    .sort((a, b) => b.running - a.running || a.name.localeCompare(b.name, 'vi'))

  const paidInvoiceIds = invoiceDocs
    .filter((inv) => inv.paymentStatus === 'PAID')
    .map((inv) => inv._id)
  const [invAdjustments, invSettlements] =
    paidInvoiceIds.length > 0
      ? await Promise.all([
          InvoiceAdjustment.find({ invoiceId: { $in: paidInvoiceIds } })
            .select('invoiceId issuedAt after.total delta.total paymentStatus')
            .lean(),
          InvoiceSettlement.find({ invoiceId: { $in: paidInvoiceIds } })
            .select('invoiceId amount')
            .lean(),
        ])
      : [[], []]

  const groupByInv = (docs) => {
    const map = new Map()
    for (const doc of docs) {
      const key = String(doc.invoiceId)
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(doc)
    }
    return map
  }
  const adjByInv = groupByInv(invAdjustments)
  const settByInv = groupByInv(invSettlements)

  const paidPeriod = { count: 0, amount: 0, collectible: 0, cappedForRate: 0 }
  const unpaidPeriod = { count: 0, amount: 0 }
  const draftPeriod = { count: 0, amount: 0 }
  const voidPeriod = { count: 0, amount: 0 }
  const unpaidNow = { count: 0, amount: 0 }
  const draftNow = { count: 0, amount: 0 }
  const adjustmentDueNow = { count: 0, amount: 0 }
  const refundDueNow = { count: 0, amount: 0 }

  for (const inv of invoiceDocs) {
    const invTotal = num(inv.total)
    const inPeriodFlag = inv.issuedAt ? inRange(new Date(inv.issuedAt), from, to) : false

    if (inv.paymentStatus === 'PAID') {
      const key = String(inv._id)
      const adjs = adjByInv.get(key) || []
      const setts = settByInv.get(key) || []
      const ordered = [...adjs].sort(
        (a, b) =>
          new Date(a.issuedAt) - new Date(b.issuedAt) || String(a._id).localeCompare(String(b._id))
      )
      const latestTotal = ordered.length ? num(ordered[ordered.length - 1].after?.total) : invTotal
      const balance = computeInvoiceBalance({ invoice: inv, adjustments: adjs, settlements: setts }) ?? 0
      const collected = latestTotal - balance

      if (balance > 0) {
        adjustmentDueNow.count += 1
        adjustmentDueNow.amount += balance
      } else if (balance < 0) {
        refundDueNow.count += 1
        refundDueNow.amount += Math.abs(balance)
      }
      if (inPeriodFlag) {
        paidPeriod.count += 1
        paidPeriod.amount += collected
        paidPeriod.collectible += latestTotal
        paidPeriod.cappedForRate += Math.min(collected, latestTotal)
      }
    } else if (inv.paymentStatus === 'UNPAID') {
      unpaidNow.count += 1
      unpaidNow.amount += invTotal
      if (inPeriodFlag) {
        unpaidPeriod.count += 1
        unpaidPeriod.amount += invTotal
      }
    } else if (inv.paymentStatus === 'DRAFT') {
      draftNow.count += 1
      draftNow.amount += invTotal
      if (inPeriodFlag) {
        draftPeriod.count += 1
        draftPeriod.amount += invTotal
      }
    } else if (inv.paymentStatus === 'VOID' && inPeriodFlag) {
      voidPeriod.count += 1
      voidPeriod.amount += invTotal
    }
  }

  const collectibleCount = paidPeriod.count + unpaidPeriod.count + draftPeriod.count
  const collectibleAmount = paidPeriod.collectible + unpaidPeriod.amount + draftPeriod.amount

  const invoiceStats = {
    available: canViewInvoices,
    outstandingNow: {
      count: unpaidNow.count + draftNow.count + adjustmentDueNow.count,
      amount: round(unpaidNow.amount + draftNow.amount + adjustmentDueNow.amount),
      unpaidCount: unpaidNow.count,
      unpaidAmount: round(unpaidNow.amount),
      draftCount: draftNow.count,
      draftAmount: round(draftNow.amount),
      adjustmentDueCount: adjustmentDueNow.count,
      adjustmentDueAmount: round(adjustmentDueNow.amount),
      refundDueCount: refundDueNow.count,
      refundDueAmount: round(refundDueNow.amount),
    },
    inPeriod: {
      totalCount: collectibleCount + voidPeriod.count,
      totalAmount: round(collectibleAmount + voidPeriod.amount),
      collectibleCount,
      collectibleAmount: round(collectibleAmount),
      paidCount: paidPeriod.count,
      paidAmount: round(paidPeriod.amount),
      unpaidCount: unpaidPeriod.count,
      unpaidAmount: round(unpaidPeriod.amount),
      draftCount: draftPeriod.count,
      draftAmount: round(draftPeriod.amount),
      voidCount: voidPeriod.count,
      voidAmount: round(voidPeriod.amount),
      collectionRatePct: rate(paidPeriod.cappedForRate, collectibleAmount),
    },
  }

  const toCountMap = (rows = []) => new Map(rows.map((row) => [row._id, num(row.count)]))
  const ticketFacet = ticketAgg[0] || {}
  const openMap = toCountMap(ticketFacet.openNow)
  const ticketStatusMap = toCountMap(ticketFacet.periodByStatus)
  const openCount = openMap.get('OPEN') || 0
  const inReviewCount = openMap.get('IN_REVIEW') || 0
  const needsInfoCount = openMap.get('NEEDS_INFO') || 0
  const approvedCount = openMap.get('APPROVED') || 0
  const periodByType = (ticketFacet.periodByType || [])
    .map((row) => ({ type: row._id, count: num(row.count) }))
    .filter((row) => row.type && row.count > 0)
    .sort((a, b) => b.count - a.count)
  const periodTotalTickets = periodByType.reduce((sum, row) => sum + row.count, 0)
  const periodDoneTickets = ticketStatusMap.get('DONE') || 0
  const periodRejectedTickets = ticketStatusMap.get('REJECTED') || 0
  const periodCancelledTickets = ticketStatusMap.get('CANCELLED') || 0
  const periodActiveTickets = Math.max(
    0,
    periodTotalTickets - periodDoneTickets - periodRejectedTickets - periodCancelledTickets
  )

  const ticketStats = {
    available: canViewTickets,
    openNow: {
      total: openCount + inReviewCount + needsInfoCount + approvedCount,
      open: openCount,
      inReview: inReviewCount,
      needsInfo: needsInfoCount,
      approved: approvedCount,
    },
    inPeriod: {
      total: periodTotalTickets,
      active: periodActiveTickets,
      done: periodDoneTickets,
      rejected: periodRejectedTickets,
      cancelled: periodCancelledTickets,
      resolutionRatePct: rate(
        periodDoneTickets,
        periodDoneTickets + periodRejectedTickets + periodActiveTickets
      ),
      byType: periodByType,
    },
  }

  const reviewFacet = reviewAgg[0] || {}
  const revPeriod = reviewFacet.inPeriod?.[0] || {
    total: 0,
    avgResultRating: null,
    avgStaffRating: null,
    lowCount: 0,
  }
  const round1 = (val) =>
    typeof val === 'number' && Number.isFinite(val) ? Math.round(val * 10) / 10 : null
  const buildRatingDistribution = (rows) => {
    const map = new Map()
    let total = 0
    for (const row of rows || []) {
      const rating = Number(row._id)
      const count = Number(row.count || 0)
      if (rating >= 1 && rating <= 5 && count > 0) {
        map.set(rating, count)
        total += count
      }
    }
    return [5, 4, 3, 2, 1].map((rating) => {
      const count = map.get(rating) || 0
      return {
        rating,
        count,
        sharePct: total > 0 ? Math.round((count / total) * 1000) / 10 : 0,
      }
    })
  }
  const reviewStats = {
    inPeriod: {
      total: Number(revPeriod.total || 0),
      avgResultRating: round1(revPeriod.avgResultRating),
      avgStaffRating: round1(revPeriod.avgStaffRating),
      lowCount: Number(revPeriod.lowCount || 0),
      ratingDistribution: buildRatingDistribution(reviewFacet.distributionInPeriod),
      staffRatingDistribution: buildRatingDistribution(reviewFacet.staffDistributionInPeriod),
    },
    lowCountAllTime: Number(reviewFacet.lowAllTime?.[0]?.count || 0),
  }

  return ok(res, {
    range: { from, to, groupBy },
    scope: isFinanceViewAll ? 'ALL' : 'OWN_PROJECTS',
    note: 'Doanh thu thuần và giá vốn chưa VAT; giảm giá phân bổ theo tỷ trọng hóa đơn.',
    summary: {
      revenue: round(totalRevenue),
      webRevenue: round(totals.web),
      serviceRevenue: round(totals.serviceRevenue),
      recurringSharePct:
        totals.web < 0 || totals.serviceRevenue < 0 ? null : rate(totals.serviceRevenue, totalRevenue),
      grossProfit: round(grossProfit),
      marginPct: totalRevenue > 0 ? Math.round((grossProfit / totalRevenue) * 1000) / 10 : null,
      discount: round(totals.discount),
      discountExVat: round(totals.discountExVat),
      discountVat: round(totals.discountVat),
      mrr: round(mrr),
      arr: round(mrr * 12),
      scheduledChurnMrr: round(scheduledChurnMrr),
    },
    retention: {
      ...retention,
      renewalRatePct: rate(retention.renewed, retention.due),
      churnRatePct: rate(retention.churned, retention.due),
    },
    upcomingRenewalValue: {
      next30: round(upcoming.d30),
      next60: round(upcoming.d60),
      next90: round(upcoming.d90),
    },
    upcomingRenewals: {
      next30: upcomingItems.d30,
      next60: upcomingItems.d60,
      next90: upcomingItems.d90,
    },
    attachRatePct: rate(projectsWithServices.withServices, projectsWithServices.total),
    concentration: {
      top5SharePct: rate(top5Revenue, positiveCustomerTotal),
    },
    serviceUsage,
    invoices: invoiceStats,
    tickets: ticketStats,
    reviews: reviewStats,
    timeline,
    services: serviceRows,
    vendors: vendorRows,
    topCustomers: positiveCustomers.slice(0, 10),
    topPackages,
    // "Gói không phát sinh giao dịch" là số liệu toàn danh mục, chỉ admin có
    deadPackages: isFinanceViewAll ? deadPackages : [],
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