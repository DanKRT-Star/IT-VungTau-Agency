import { addRecentPackageTransactions } from '#domain/packageStats.js'
import { pickRenewalPricing } from '#domain/renewalPricing.js'
import { buildRenewedDueKeys, retentionOutcome } from '#domain/retention.js'
import { bucketKey, getOrInitBucket, inRange } from '#domain/statsBuckets.js'
import { toIdString } from '#utils/ids.js'
import { num } from '#utils/numbers.js'
import { DAY_MS } from '#utils/time.js'

const round = (v) => Math.round(v)
const rate = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null)
const margin = (revenue, cost) =>
  revenue > 0 ? Math.round(((revenue - cost) / revenue) * 1000) / 10 : null

const emptySlot = () => ({ web: 0, webCost: 0, serviceRevenue: 0, serviceCost: 0 })

export const aggregateOverviewData = ({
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
}) => {
  const packagesByService = new Map(services.map((svc) => [toIdString(svc._id), svc.packages || []]))
  const liveItems = new Map(
    liveProjects.flatMap((p) => (p.serviceItems || []).map((i) => [toIdString(i._id), i]))
  )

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
    getOrInitBucket(byService, id, {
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
    getOrInitBucket(byVendor, id, {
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
    const firstServiceLine = event.lines?.find((line) => line.kind === 'SERVICE')
    const serviceId = toIdString(event.serviceId) || toIdString(firstServiceLine?.serviceId)
    const vendorId = toIdString(event.vendorId) || toIdString(firstServiceLine?.vendorId)
    const eventItem =
      liveItems.get(toIdString(event.serviceItemId)) ||
      liveItems.get(toIdString(firstServiceLine?.serviceItemId))
    const serviceName =
      event.serviceId?.name || firstServiceLine?.serviceId?.name || eventItem?.serviceId?.name
    const vendorName =
      event.vendorId?.name || firstServiceLine?.vendorId?.name || eventItem?.vendorId?.name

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
      if ((event.lines || []).some((line) => line.kind === 'SERVICE')) {
        projectsWithServices.withServices++
      }
    }

    if (!inPeriod) continue

    const customerRow = getOrInitBucket(byCustomer, customerId, {
      id: customerId,
      name: customerName,
      revenue: 0,
      profit: 0,
      projects: 0,
    })
    if (event.eventType === 'SALE' && event.isInitial) customerRow.projects++

    const slot = getOrInitBucket(byBucket, bucketKey(occurredAt, groupBy), emptySlot())

    for (const line of event.lines || []) {
      const revenue = num(line.revenue)
      const cost = num(line.cost)
      totals.discount += num(line.discountGross)
      totals.discountExVat += num(line.discountExVat)
      totals.discountVat += num(line.discountVat)

      customerRow.revenue += revenue
      customerRow.profit += revenue - cost

      if (line.kind === 'WEB') {
        totals.web += revenue
        totals.webCost += cost
        slot.web += revenue
        slot.webCost += cost
        continue
      }

      const lineItem = liveItems.get(toIdString(line.serviceItemId))
      const service = ensureService(
        toIdString(line.serviceId),
        line.serviceId?.name || lineItem?.serviceId?.name
      )
      const vendor = ensureVendor(
        toIdString(line.vendorId),
        line.vendorId?.name || lineItem?.vendorId?.name
      )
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
      const serviceId = toIdString(item.serviceId)
      const vendorId = toIdString(item.vendorId)
      const service = ensureService(serviceId, item.serviceId?.name)
      if (vendorId) ensureVendor(vendorId, item.vendorId?.name)

      const running =
        ['ACTIVE', 'EXPIRING_SOON'].includes(item.status) &&
        new Date(item.startDate) <= now &&
        new Date(item.endDate) > now
      if (!running) continue

      const packageId = toIdString(item.packageId)
      if (packageId) {
        if (!activePackageProjects.has(packageId)) {
          activePackageProjects.set(packageId, new Set())
        }
        activePackageProjects.get(packageId).add(toIdString(project._id))
      }

      service.running++
      // Chu kỳ đang chạy: lần gia hạn gần nhất (giá tại thời điểm gia hạn) hoặc chính gói nếu chưa gia hạn.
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
      // Dự báo lần gia hạn tới theo giá hiện hành trong danh mục (xem pickRenewalPricing)
      const nextPricing = pickRenewalPricing(item, packagesByService.get(serviceId))
      const value = num(nextPricing.sellingPrice) * duration
      const upcomingItem = {
        projectId: toIdString(project._id),
        serviceItemId: toIdString(item._id),
        customerId: toIdString(project.customerId),
        serviceId,
        packageId,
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
      if (recentTransactions > 0) topPackages.push({ ...packageRow, recentTransactions })
      else deadPackages.push(packageRow)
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

  return {
    summary: {
      revenue: round(totalRevenue),
      webRevenue: round(totals.web),
      serviceRevenue: round(totals.serviceRevenue),
      recurringSharePct:
        totals.web < 0 || totals.serviceRevenue < 0
          ? null
          : rate(totals.serviceRevenue, totalRevenue),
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
    timeline,
    services: serviceRows,
    vendors: vendorRows,
    topCustomers: positiveCustomers.slice(0, 10),
    topPackages,
    // "Gói không phát sinh giao dịch" là số liệu toàn danh mục, chỉ người có finance.view_all xem
    deadPackages: isFinanceViewAll ? deadPackages : [],
  }
}
