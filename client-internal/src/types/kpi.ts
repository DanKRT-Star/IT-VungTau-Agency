export interface KpiComponent {
  key: string
  label: string
  // Trọng số (%) của thành phần trong điểm tổng
  weight: number
  // 0 - 1; null = chưa có dữ liệu nên không tính vào điểm
  value: number | null
  detail: string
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

interface StaffKpiBase {
  user: { _id: string; username: string; displayName: string; isActive: boolean }
  period: { from: string; to: string }
  generatedAt: string
  // 0 - 100; null khi chưa có thành phần nào có dữ liệu
  score: number | null
  components: KpiComponent[]
  // Có khi là số đã được admin chốt
  closure?: { closedAt: string; closedByName: string; reason?: string }
}

export type StaffKpi =
  | (StaffKpiBase & { role: 'dev'; metrics: DevKpiMetrics })
  | (StaffKpiBase & { role: 'pm'; metrics: PmKpiMetrics })

// Phạm vi xuất báo cáo KPI: toàn bộ nhân sự (admin), một nhân sự (admin), hoặc chính mình
export type KpiReportScope = { type: 'all' } | { type: 'me' } | { type: 'staff'; id: string }