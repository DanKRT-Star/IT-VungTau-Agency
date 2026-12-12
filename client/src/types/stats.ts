export type StatsGroupBy = 'hour' | 'day' | 'week' | 'month' | 'quarter' | 'year'

// Tham số gửi lên /stats/overview
export interface StatsQuery {
  from?: string
  to?: string
  groupBy?: StatsGroupBy
}

// key theo groupBy: hour 2026-12-08T14 · day/week(thứ Hai) 2026-12-08 · month 2026-12 · quarter 2026-Q4 · year 2026
export interface StatsTimelinePoint {
  key: string
  revenue: number
  profit: number
}

export interface StatsSummary {
  revenue: number
  webRevenue: number
  serviceRevenue: number
  recurringSharePct: number | null
  grossProfit: number
  marginPct: number | null
  discount: number
  discountExVat: number
  discountVat: number
  mrr: number
  arr: number
  scheduledChurnMrr: number
}

export interface StatsServiceRow {
  id: string
  name: string
  sold: number
  renewals: number
  running: number
  revenue: number
  cost: number
  profit: number
  marginPct: number | null
  renewalRatePct: number | null
  churnRatePct: number | null
}

export interface StatsVendorRow {
  id: string
  name: string
  revenue: number
  cost: number
  profit: number
  marginPct: number | null
  churnRatePct: number | null
}

export interface StatsCustomerRow {
  id: string
  name: string
  revenue: number
  profit: number
  projects: number
}

export interface StatsPackageRow {
  packageId: string
  serviceId: string
  serviceName: string
  packageName: string
  activeProjectCount: number
}

export interface StatsTopPackage extends StatsPackageRow {
  recentTransactions: number
}

export interface StatsUpcomingRenewal {
  projectId: string
  serviceItemId: string
  customerId: string
  serviceId: string
  packageId: string
  projectName: string
  customerName: string
  serviceName: string
  packageName: string
  endDate: string
  value: number
}

export interface StatsOverview {
  range: { from: string; to: string; groupBy: StatsGroupBy }
  note: string
  summary: StatsSummary
  retention: {
    due: number
    renewed: number
    churned: number
    renewalRatePct: number | null
    churnRatePct: number | null
  }
  upcomingRenewalValue: { next30: number; next60: number; next90: number }
  upcomingRenewals: {
    next30: StatsUpcomingRenewal[]
    next60: StatsUpcomingRenewal[]
    next90: StatsUpcomingRenewal[]
  }
  attachRatePct: number | null
  concentration: { top5SharePct: number | null }
  timeline: StatsTimelinePoint[]
  services: StatsServiceRow[]
  vendors: StatsVendorRow[]
  topCustomers: StatsCustomerRow[]
  topPackages: StatsTopPackage[]
  deadPackages: StatsPackageRow[]
}