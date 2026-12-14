import type { Customer } from "./customer"
import type {
  Project,
  ProjectCreatePayload,
  ProjectStatus,
  ProjectUpdatePayload,
} from "./project"
import type { ServiceCatalog, ServicePackage } from "./service"
import type { Supporter, Vendor } from "./vendor"
import type {
  AuthUser,
  CreateStaffPayload,
  StaffAccount,
  StaffPresencePeriod,
  ChangePasswordPayload,
  UpdateStaffPayload,
} from './auth'
import type { AuditLog, AuditLogFilters, AuditLogPagination } from './auditLog'
import type { Invoice } from './invoice'
import type { StatsOverview } from './stats'
import type { Board } from "./board"
import type { WorkspaceBoard } from "./workspace"
import type { BoardCardItem, CardCommentItem } from "./card"
import type { KpiReportScope, StaffKpi } from "./kpi"

export interface CustomerState {
  customers: Customer[]
  selectedCustomer: Customer | null
  loading: boolean
  error: string | null
  reset: () => void
  setSelectedCustomer: (customer: Customer | null) => void
  fetchCustomers: () => Promise<void>
  fetchCustomerById: (id: string) => Promise<Customer | null>
  createCustomer: (payload: Omit<Customer, '_id'>) => Promise<Customer | null>
  updateCustomer: (id: string, payload: Partial<Omit<Customer, '_id'>>) => Promise<boolean>
  deleteCustomer: (id: string) => Promise<boolean>
}

export interface VendorState {
  vendors: Vendor[]
  supporters: Supporter[]
  loading: boolean
  error: string | null
  reset: () => void
  fetchVendorsAndSupporters: () => Promise<void>
  fetchVendorById: (id: string) => Promise<Vendor | null>
  createVendor: (payload: {
    name: string
    taxCode: string
    address?: string
    supporterId?: string | null
  }) => Promise<boolean>
  updateVendor: (
    id: string,
    payload: {
      name?: string
      taxCode?: string
      address?: string
      supporterId?: string | null
    }
  ) => Promise<boolean>
  deleteVendor: (id: string) => Promise<boolean>
  createSupporter: (payload: Omit<Supporter, '_id'>) => Promise<boolean>
  updateSupporter: (id: string, payload: Partial<Omit<Supporter, '_id'>>) => Promise<boolean>
  deleteSupporter: (id: string) => Promise<boolean>
}

export interface ServiceState {
  services: ServiceCatalog[]
  loading: boolean
  error: string | null
  reset: () => void
  fetchServices: () => Promise<void>
  createService: (payload: Omit<ServiceCatalog, '_id'>) => Promise<boolean>
  deleteService: (id: string) => Promise<boolean>
  addPackage: (serviceId: string, pkg: ServicePackage) => Promise<boolean>
  updatePackage: (
    serviceId: string,
    packageId: string,
    pkg: Partial<ServicePackage>
  ) => Promise<boolean>
  removePackage: (serviceId: string, packageId: string) => Promise<boolean>
}

export interface ProjectState {
  projects: Project[]
  loading: boolean
  reminderLoading: boolean
  lastReminderMessage: string | null
  error: string | null
  reset: () => void
  fetchProjects: () => Promise<void>
  fetchProjectById: (id: string) => Promise<Project | null>
  createProject: (payload: ProjectCreatePayload) => Promise<Project | null>
  updateProject: (id: string, payload: ProjectUpdatePayload) => Promise<Project | null>
  deleteProject: (id: string) => Promise<boolean>
  runExpirationReminders: () => Promise<void>
  renewServiceItem: (
    projectId: string,
    itemId: string,
    payload: { duration: number; reason?: string }
  ) => Promise<Project | null>
  renewServiceItems: (
    projectId: string,
    payload: { items: Array<{ itemId: string; duration: number }>; reason?: string }
  ) => Promise<Project | null>
  cancelServiceItem: (
    projectId: string,
    itemId: string,
    payload?: { reason?: string }
  ) => Promise<Project | null>
  undoCancelServiceItem: (projectId: string, itemId: string) => Promise<Project | null>
  addProjectMember: (
    projectId: string,
    payload: { userId: string; role?: 'MEMBER' | 'VIEWER' }
  ) => Promise<boolean>
  removeProjectMember: (projectId: string, memberId: string) => Promise<boolean>
  updateProjectStatus: (
    projectId: string,
    payload: { status: ProjectStatus; reason?: string }
  ) => Promise<boolean>
  updateProjectDeadline: (projectId: string, deadline: string | null) => Promise<boolean>
}

export interface AuthState {
  user: AuthUser | null
  accessToken: string | null
  loading: boolean
  initialized: boolean
  error: string | null
  signIn: (username: string, password: string) => Promise<boolean>
  signOut: () => Promise<void>
  refreshSession: () => Promise<string | null>
  refreshProfile: () => Promise<AuthUser | null>
  changePassword: (payload: ChangePasswordPayload) => Promise<boolean>
  clearError: () => void
}

export interface AuditLogState {
  auditLogs: AuditLog[]
  pagination: AuditLogPagination
  loading: boolean
  error: string | null
  reset: () => void
  fetchAuditLogs: (filters: AuditLogFilters) => Promise<void>
}

export interface InvoiceState {
  invoices: Invoice[]
  loading: boolean
  updatingPayment: boolean
  error: string | null
  clearError: () => void
  fetchInvoices: () => Promise<void>
  updatePaymentStatus: (
    id: string,
    paymentStatus: Invoice['paymentStatus']
  ) => Promise<Invoice | null>
}

export interface StatsState {
  overview: StatsOverview | null
  overviewKey: string | null
  loadingKey: string | null
  error: string | null
  errorKey: string | null
  fetchOverview: (params: { from?: string; to?: string }) => Promise<void>
}

export interface StaffState {
  staffAccounts: StaffAccount[]
  selectedStaff: StaffAccount | null
  presencePeriods: StaffPresencePeriod[]
  kpi: StaffKpi | null
  // KPI của chính người đang đăng nhập (trang cá nhân)
  myKpi: StaffKpi | null
  loading: boolean
  presenceLoading: boolean
  kpiLoading: boolean
  myKpiLoading: boolean
  exportingKpi: boolean
  saving: boolean
  busyUserId: string | null
  error: string | null
  presenceError: string | null
  kpiError: string | null
  myKpiError: string | null
  clearError: () => void
  fetchStaffAccounts: () => Promise<void>
  recordPresenceHeartbeat: () => Promise<void>
  fetchPresenceForDay: (id: string, from: string, to: string) => Promise<void>
  fetchStaffKpi: (id: string, from: string, to: string) => Promise<void>
  fetchMyKpi: (from: string, to: string) => Promise<void>
  exportKpiReport: (scope: KpiReportScope, from: string, to: string) => Promise<void>
  createStaffAccount: (payload: CreateStaffPayload) => Promise<boolean>
  updateStaffAccount: (id: string, payload: UpdateStaffPayload) => Promise<boolean>
  deactivateStaffAccount: (id: string) => Promise<boolean>
}

export interface WorkspaceState {
  boards: WorkspaceBoard[]
  // Người dùng sở hữu dữ liệu đang lưu. Khác người đang đăng nhập thì coi như rỗng (tránh lộ dữ liệu giữa các tài khoản)
  ownerId: string | null
  loading: boolean
  error: string | null
  reset: () => void
  fetchWorkspace: () => Promise<void>
}

export interface BoardState {
  boards: Record<string, Board>
  loading: boolean
  saving: boolean
  error: string | null
  reset: () => void
  fetchBoard: (projectId: string) => Promise<Board | null>
  createColumn: (
    projectId: string,
    payload: { name: string; isDone?: boolean }
  ) => Promise<boolean>
  updateColumn: (
    projectId: string,
    columnId: string,
    payload: { name?: string; isDone?: boolean }
  ) => Promise<boolean>
  reorderColumns: (projectId: string, columnIds: string[]) => Promise<boolean>
  deleteColumn: (projectId: string, columnId: string) => Promise<boolean>
  // Cập nhật trạng thái dự án hiển thị trên đầu trang bảng (sau khi đổi trạng thái thành công)
  setProjectStatus: (projectId: string, status: ProjectStatus) => void
  setProjectDeadline: (projectId: string, deadline: string | null) => void
}

export interface CardStoreState {
  cardsByProject: Record<string, BoardCardItem[]>
  loadingCards: boolean
  activeCardId: string | null
  comments: CardCommentItem[]
  loadingDetail: boolean
  submitting: boolean
  error: string | null

  reset: () => void
  fetchCards: (projectId: string) => Promise<void>
  openCardModal: (projectId: string, cardId: string) => Promise<void>
  closeCardModal: () => void
  createCard: (
    projectId: string,
    payload: {
      columnId: string
      title: string
      description?: string
      deadline?: string | null
      estimate?: number | null
      assignees?: string[]
    }
  ) => Promise<boolean>
  updateCard: (
    projectId: string,
    cardId: string,
    payload: {
      title?: string
      description?: string
      deadline?: string | null
      estimate?: number | null
      assignees?: string[]
    }
  ) => Promise<boolean>
  moveCard: (
    projectId: string,
    cardId: string,
    payload: { targetColumnId: string; targetIndex?: number }
  ) => Promise<boolean>
  deleteCard: (projectId: string, cardId: string) => Promise<boolean>
  addTask: (
    projectId: string,
    cardId: string,
    payload: { title: string; assigneeId?: string | null }
  ) => Promise<boolean>
  toggleTaskDone: (
    projectId: string,
    cardId: string,
    taskId: string,
    isDone: boolean
  ) => Promise<boolean>
  removeTask: (projectId: string, cardId: string, taskId: string) => Promise<boolean>
  addComment: (projectId: string, cardId: string, content: string) => Promise<boolean>
}

import type {
  CreateRecurringTargetPayload,
  CreateTargetLogPayload,
  RecurringTargetItem,
  TargetAssigneeUser,
  TargetFrequency,
} from './target'

export interface TargetStoreState {
  frequency: TargetFrequency
  periodKey: string
  items: RecurringTargetItem[]
  staffOptions: TargetAssigneeUser[]
  loading: boolean
  loadingStaff: boolean
  submitting: boolean
  error: string | null
  reset: () => void
  fetchTargets: (frequency?: TargetFrequency, period?: string) => Promise<void>
  fetchStaff: () => Promise<void>
  createTarget: (payload: CreateRecurringTargetPayload) => Promise<boolean>
  addTargetLog: (targetId: string, payload: CreateTargetLogPayload) => Promise<boolean>
  archiveTarget: (targetId: string) => Promise<boolean>
}