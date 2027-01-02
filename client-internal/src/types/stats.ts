import type { TicketType } from './ticket'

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
  mrr?: number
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

export interface StatsServiceUsageRow {
  id: string
  name: string
  running: number
  sharePct: number | null
}

export interface StatsInvoiceSummary {
  available: boolean
  outstandingNow: {
    count: number
    amount: number
    unpaidCount: number
    unpaidAmount: number
    draftCount: number
    draftAmount: number
    adjustmentDueCount?: number
    adjustmentDueAmount?: number
    refundDueCount?: number
    refundDueAmount?: number
  }
  inPeriod: {
    totalCount: number
    totalAmount: number
    collectibleCount: number
    collectibleAmount: number
    paidCount: number
    paidAmount: number
    unpaidCount: number
    unpaidAmount: number
    draftCount: number
    draftAmount: number
    voidCount: number
    voidAmount: number
    collectionRatePct: number | null
  }
}

export interface StatsTicketSummary {
  available: boolean
  openNow: {
    total: number
    open: number
    inReview: number
    needsInfo: number
    approved: number
  }
  inPeriod: {
    total: number
    active: number
    done: number
    rejected: number
    cancelled: number
    resolutionRatePct: number | null
    byType: Array<{ type: TicketType; count: number }>
  }
}

export interface StatsRatingBucket {
  rating: number
  count: number
  sharePct: number
}

export interface StatsReviewSummary {
  inPeriod: {
    total: number
    avgResultRating: number | null
    avgStaffRating: number | null
    lowCount: number
    ratingDistribution?: StatsRatingBucket[]
    staffRatingDistribution?: StatsRatingBucket[]
  }
  lowCountAllTime: number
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
  serviceUsage: StatsServiceUsageRow[]
  invoices: StatsInvoiceSummary
  tickets: StatsTicketSummary
  reviews?: StatsReviewSummary
  timeline: StatsTimelinePoint[]
  services: StatsServiceRow[]
  vendors: StatsVendorRow[]
  topCustomers: StatsCustomerRow[]
  topPackages: StatsTopPackage[]
  deadPackages: StatsPackageRow[]
}

export interface MyOverview {
  range: { from: string; to: string }
  capabilities: {
    canViewStats: boolean
    canViewInvoices: boolean
    canViewTickets: boolean
    canViewProjects: boolean
    canViewCustomers: boolean
    canViewOwnKpi: boolean
  }
  workspace: {
    workspaceCount: number
    openCards: number
    overdueCards: number
  }
  tickets: StatsTicketSummary
  invoices: StatsInvoiceSummary
  projects: {
    available: boolean
    total: number
    active: number
    completed: number
    paused: number
    draft: number
    expiringSoon30: number
  }
  customers: {
    available: boolean
    total: number
    portalEnabled: number
  }
  reviews: StatsReviewSummary
}