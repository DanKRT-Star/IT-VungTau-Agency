export type KpiSectionKey =
  | 'execution'
  | 'attendance'
  | 'workspace'
  | 'project'
  | 'ticket'
  | 'invoice'
  | 'customer'
  | 'satisfaction'

export interface KpiComponent {
  key: string
  label: string
  // Trọng số tương đối (0 = chỉ hiển thị, không tính vào điểm tổng)
  weight: number
  // 0 - 1; null = chưa có dữ liệu nên không tính vào điểm
  value: number | null
  detail: string
  sectionKey?: KpiSectionKey
  sectionLabel?: string
}

export interface DevKpiMetrics {
  workingDays: number
  cardsDone: number
  cardsDoneCount: number
  effortHours: number
  estimatedShare: number | null
  tasksDone: number
  onTime: number
  withDeadline: number
  onTimeRate: number | null
  overdueOpen: number
  openCards: number
  openTasks: number
  medianCycleDays: number | null
  comments: number
  onlineHours: number
  activeDays: number
}

export interface PmKpiMetrics {
  projectsTotal: number
  byStatus: Record<'DRAFT' | 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'CANCELLED', number>
  created: number
  completed: number
  cancelled: number
  paused: number
  onTimeProjects: number
  completedWithDeadline: number
  onTimeRate: number | null
  progress: number | null
  totalCards: number
  doneCards: number
  openCards: number
  overdueOpen: number
  unassignedOpen: number
  noDeadlineOpen: number
  noEstimateOpen: number
  staleOpen: number
  planningRate: number | null
  teamCardsDone: number
  teamTasksDone: number
  renewals: number
  churn: number
}

export interface ExecutionKpiMetrics {
  workingDays: number
  cardsDone: number
  cardsDoneCount: number
  effortHours: number
  estimatedShare: number | null
  tasksDone: number
  onTime: number
  withDeadline: number
  onTimeRate: number | null
  overdueOpen: number
  openCards: number
  openTasks: number
  medianCycleDays: number | null
  comments: number
}

export interface AttendanceKpiMetrics {
  workingDays: number
  onlineHours: number
  activeDays: number
  minMinutes: number
}

export interface WorkspaceKpiMetrics {
  workspaceCount: number
  progress: number | null
  totalCards: number
  doneCards: number
  openCards: number
  overdueOpen: number
  unassignedOpen: number
  noDeadlineOpen: number
  noEstimateOpen: number
  staleOpen: number
  staleCardDays: number
  planningRate: number | null
  teamCardsDone: number
  teamTasksDone: number
}

export interface ProjectKpiMetrics {
  projectsTotal: number
  byStatus: Record<'DRAFT' | 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'CANCELLED', number>
  created: number
  completed: number
  cancelled: number
  paused: number
  onTimeProjects: number
  completedWithDeadline: number
  onTimeRate: number | null
  renewals: number
  churn: number
  retentionRate: number | null
}

export interface TicketKpiMetrics {
  openInScope: number
  staleInScope: number
  staleTicketDays: number
  reviewedByMe: number
  completedByMe: number
  rejectedByMe: number
  messagesByMe: number
  resolutionRate: number | null
}

export interface InvoiceKpiMetrics {
  canVerifyPayments: boolean
  paidCount: number
  paidAmount: number
  collectibleCount: number
  collectibleAmount: number
  outstandingCount: number
  outstandingAmount: number
  paymentTicketsOpen: number
  paymentTicketsStale: number
  paymentTicketsReviewedByMe: number
  staleTicketDays: number
  collectionRate: number | null
  reconciliationRate: number | null
}

export interface CustomerKpiMetrics {
  assignedCustomers: number
  activePortalCustomers: number
  newCustomersInPeriod: number
  portalAccountsProvisioned: number
  portalCoverageRate: number | null
}

export interface SatisfactionKpiMetrics {
  reviewCount: number
  avgStars: number | null
  lowCount: number
  minReviewsForScore: number
}

interface KpiSectionBase {
  key: KpiSectionKey
  label: string
  description: string
  score: number | null
  components: KpiComponent[]
}

export type KpiSection =
  | (KpiSectionBase & { key: 'execution'; metrics: ExecutionKpiMetrics })
  | (KpiSectionBase & { key: 'attendance'; metrics: AttendanceKpiMetrics })
  | (KpiSectionBase & { key: 'workspace'; metrics: WorkspaceKpiMetrics })
  | (KpiSectionBase & { key: 'project'; metrics: ProjectKpiMetrics })
  | (KpiSectionBase & { key: 'ticket'; metrics: TicketKpiMetrics })
  | (KpiSectionBase & { key: 'invoice'; mode: 'action' | 'monitor'; metrics: InvoiceKpiMetrics })
  | (KpiSectionBase & { key: 'customer'; metrics: CustomerKpiMetrics })
  | (KpiSectionBase & { key: 'satisfaction'; metrics: SatisfactionKpiMetrics })

export interface KpiTargets {
  devHoursPerDay: number
  activeDayMinMinutes: number
  staleCardDays: number
  staleTicketDays: number
  minReviewsForScore: number
}

export interface KpiConfigCatalogComponent {
  key: string
  label: string
  description: string
  defaultWeight: number
}

export interface KpiConfigCatalogSection {
  key: KpiSectionKey
  label: string
  permissionHint: string
  description: string
  components: KpiConfigCatalogComponent[]
}

export interface KpiConfigResponse {
  weights: Record<string, number>
  targets: KpiTargets
  catalog: KpiConfigCatalogSection[]
  targetLimits: Record<keyof KpiTargets, { min: number; max: number; label: string }>
  updatedAt: string | null
  updatedByName: string
}

interface StaffKpiBase {
  user: {
    _id: string
    username: string
    displayName: string
    isActive: boolean
    permissions?: string[]
  }
  role: string
  period: { from: string; to: string }
  generatedAt: string
  // 0 - 100; null khi chưa có thành phần nào có dữ liệu
  score: number | null
  components: KpiComponent[]
  // Có khi là số đã được admin chốt
  closure?: { closedAt: string; closedByName: string; reason?: string }
}

export type StaffKpi =
  | (StaffKpiBase & {
      schemaVersion: 2
      sections: KpiSection[]
      weights: Record<string, number>
      targets: KpiTargets
    })
  | (StaffKpiBase & { schemaVersion?: 1; role: 'dev'; metrics: DevKpiMetrics; sections?: undefined })
  | (StaffKpiBase & { schemaVersion?: 1; role: 'pm'; metrics: PmKpiMetrics; sections?: undefined })

// Phạm vi xuất báo cáo KPI: toàn bộ nhân sự (admin), một nhân sự (admin), hoặc chính mình
export type KpiReportScope = { type: 'all' } | { type: 'me' } | { type: 'staff'; id: string }
