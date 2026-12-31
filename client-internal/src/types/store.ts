import type {
  Customer,
  CustomerPayload,
  GrantCustomerPortalAccountPayload,
  ResetCustomerPortalPasswordPayload,
} from "./customer"
import type {
  AddServiceItemsPayload,
  Project,
  ProjectCreatePayload,
  ProjectStatus,
  ProjectUpdatePayload,
} from "./project"
import type { ServiceCatalog, ServicePackage, ServicePackageItem } from "./service"
import type { Supporter, SupporterPayload, Vendor, VendorPayload } from "./vendor"
import type {
  AuthUser,
  CreateStaffPayload,
  PermissionCatalog,
  StaffAccount,
  StaffPresencePeriod,
  ChangePasswordPayload,
  UpdateTwoFactorPayload,
  UpdateStaffPayload,
  PendingOtp,
} from './auth'
import type { AuditLog, AuditLogFilters, AuditLogPagination } from './auditLog'
import type { Invoice } from './invoice'
import type { BulkDeleteResult, PaginationMeta } from './pagination'
import type { CustomerListParams } from '../services/customerService'
import type { InvoiceListParams } from '../services/invoiceService'
import type { ProjectListParams } from '../services/projectService'
import type { ServicePackageListParams } from '../services/serviceCatalogService'
import type { StaffListParams } from '../services/staffService'
import type { SupporterListParams, VendorListParams } from '../services/vendorService'
import type { WorkspaceListParams } from '../services/workspaceService'
import type { StatsOverview } from './stats'
import type { Board } from "./board"
import type {
  BulkAddMembersResult,
  WorkspaceBoard,
  WorkspaceCreatePayload,
  WorkspaceMemberItem,
  WorkspaceMemberRole,
  WorkspaceMeta,
  WorkspaceUpdatePayload,
} from "./workspace"
import type { BoardCardItem, CardCommentItem } from "./card"
import type { KpiReportScope, StaffKpi } from "./kpi"
import type {
  CreateStaffTicketPayload,
  TicketItem,
  TicketListParams,
  TicketMessageItem,
  UpdateTicketStatusPayload,
} from './ticket'
import type {
  CreateRecurringTargetPayload,
  CreateTargetLogPayload,
  RecurringTargetItem,
  TargetAssigneeUser,
  TargetFrequency,
  UpdateRecurringTargetPayload,
} from './target'

export interface CustomerState {
  customers: Customer[]
  paginatedCustomers: Customer[]
  pagination: PaginationMeta
  lastPageParams: CustomerListParams | null
  selectedCustomer: Customer | null
  loading: boolean
  listLoading: boolean
  error: string | null
  clearError: () => void
  reset: () => void
  setSelectedCustomer: (customer: Customer | null) => void
  fetchCustomers: () => Promise<void>
  fetchCustomersPage: (params?: CustomerListParams) => Promise<void>
  fetchCustomerById: (id: string) => Promise<Customer | null>
  createCustomer: (payload: CustomerPayload) => Promise<Customer | null>
  updateCustomer: (id: string, payload: Partial<CustomerPayload>) => Promise<boolean>
  deleteCustomer: (id: string) => Promise<boolean>
  bulkDeleteCustomers: (ids: string[]) => Promise<BulkDeleteResult | null>
  grantPortalAccount: (
    id: string,
    payload: GrantCustomerPortalAccountPayload
  ) => Promise<Customer | null>
  resetPortalPassword: (
    id: string,
    payload: ResetCustomerPortalPasswordPayload
  ) => Promise<boolean>
  updatePortalAccountStatus: (id: string, portalEnabled: boolean) => Promise<boolean>
}

export interface VendorState {
  vendors: Vendor[]
  supporters: Supporter[]
  paginatedVendors: Vendor[]
  vendorPagination: PaginationMeta
  lastVendorPageParams: VendorListParams | null
  paginatedSupporters: Supporter[]
  supporterPagination: PaginationMeta
  lastSupporterPageParams: SupporterListParams | null
  loading: boolean
  vendorListLoading: boolean
  supporterListLoading: boolean
  error: string | null
  reset: () => void
  fetchVendorsAndSupporters: () => Promise<void>
  fetchSupporters: () => Promise<void>
  fetchVendorsPage: (params?: VendorListParams) => Promise<void>
  fetchSupportersPage: (params?: SupporterListParams) => Promise<void>
  fetchVendorById: (id: string) => Promise<Vendor | null>
  createVendor: (payload: VendorPayload) => Promise<boolean>
  updateVendor: (id: string, payload: Partial<VendorPayload>) => Promise<boolean>
  deleteVendor: (id: string) => Promise<boolean>
  bulkDeleteVendors: (ids: string[]) => Promise<BulkDeleteResult | null>
  createSupporter: (payload: SupporterPayload) => Promise<boolean>
  updateSupporter: (id: string, payload: Partial<SupporterPayload>) => Promise<boolean>
  deleteSupporter: (id: string) => Promise<boolean>
  bulkDeleteSupporters: (ids: string[]) => Promise<BulkDeleteResult | null>
}

export interface ServiceState {
  services: ServiceCatalog[]
  paginatedPackages: ServicePackageItem[]
  packagePagination: PaginationMeta
  lastPackagePageParams: ServicePackageListParams | null
  loading: boolean
  packageListLoading: boolean
  error: string | null
  reset: () => void
  fetchServices: () => Promise<void>
  fetchPackagesPage: (params?: ServicePackageListParams) => Promise<void>
  createService: (payload: Omit<ServiceCatalog, '_id'>) => Promise<boolean>
  deleteService: (id: string) => Promise<boolean>
  addPackage: (serviceId: string, pkg: ServicePackage) => Promise<boolean>
  updatePackage: (
    serviceId: string,
    packageId: string,
    pkg: Partial<ServicePackage>
  ) => Promise<boolean>
  removePackage: (serviceId: string, packageId: string) => Promise<boolean>
  bulkRemovePackages: (
    items: Array<{ serviceId: string; packageId: string }>
  ) => Promise<BulkDeleteResult | null>
}

export interface ProjectState {
  projects: Project[]
  paginatedProjects: Project[]
  pagination: PaginationMeta
  lastPageParams: ProjectListParams | null
  loading: boolean
  listLoading: boolean
  reminderLoading: boolean
  lastReminderMessage: string | null
  error: string | null
  reset: () => void
  fetchProjects: () => Promise<void>
  fetchProjectsPage: (params?: ProjectListParams) => Promise<void>
  fetchProjectById: (id: string) => Promise<Project | null>
  createProject: (payload: ProjectCreatePayload) => Promise<Project | null>
  updateProject: (id: string, payload: ProjectUpdatePayload) => Promise<Project | null>
  deleteProject: (id: string) => Promise<boolean>
  bulkDeleteProjects: (ids: string[]) => Promise<BulkDeleteResult | null>
  runExpirationReminders: () => Promise<void>
  addServiceItems: (
    projectId: string,
    payload: AddServiceItemsPayload
  ) => Promise<Project | null>
  renewServiceItem: (
    projectId: string,
    itemId: string,
    payload: { duration: number; reason?: string; ticketId?: string }
  ) => Promise<Project | null>
  removeItemRenewal: (
    projectId: string,
    itemId: string,
    renewalId: string,
    payload?: { reason?: string }
  ) => Promise<Project | null>
  renewServiceItems: (
    projectId: string,
    payload: {
      items: Array<{ itemId: string; duration: number }>
      reason?: string
      ticketId?: string
    }
  ) => Promise<Project | null>
  cancelServiceItem: (
    projectId: string,
    itemId: string,
    payload?: { reason?: string; ticketId?: string }
  ) => Promise<Project | null>
  undoCancelServiceItem: (
    projectId: string,
    itemId: string,
    payload?: { reason?: string; ticketId?: string }
  ) => Promise<Project | null>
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
  signOut: () => Promise<void>
  clearSessionLocal: () => void
  refreshSession: () => Promise<string | null>
  refreshProfile: () => Promise<AuthUser | null>
  changePassword: (payload: ChangePasswordPayload) => Promise<boolean>
  systemOtpEnabled: boolean
  updateTwoFactor: (payload: UpdateTwoFactorPayload) => Promise<{ ok: boolean; error?: string }>
  clearError: () => void
  pendingOtp: PendingOtp | null
  cancelOtp: () => void
  signIn: (username: string, password: string) => Promise<'otp' | 'done' | 'failed'>
  verifyOtp: (otp: string) => Promise<boolean>
  resendOtp: () => Promise<boolean>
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
  pagination: PaginationMeta
  lastPageParams: InvoiceListParams | null
  loading: boolean
  updatingPayment: boolean
  error: string | null
  clearError: () => void
  reset: () => void
  fetchInvoices: (params?: InvoiceListParams) => Promise<void>
  updatePaymentStatus: (
    id: string,
    paymentStatus: Invoice['paymentStatus'],
    reason?: string
  ) => Promise<Invoice | null>
}

export interface StatsState {
  overview: StatsOverview | null
  overviewKey: string | null
  loadingKey: string | null
  error: string | null
  errorKey: string | null
  reset: () => void
  fetchOverview: (params: { from?: string; to?: string }) => Promise<void>
}

export interface StaffState {
  staffAccounts: StaffAccount[]
  paginatedStaffAccounts: StaffAccount[]
  pagination: PaginationMeta
  lastPageParams: StaffListParams | null
  permissionCatalog: PermissionCatalog | null
  permissionCatalogLoading: boolean
  permissionCatalogError: string | null
  selectedStaff: StaffAccount | null
  presencePeriods: StaffPresencePeriod[]
  kpi: StaffKpi | null
  // KPI của chính người đang đăng nhập (trang cá nhân)
  myKpi: StaffKpi | null
  loading: boolean
  listLoading: boolean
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
  reset: () => void
  fetchPermissionCatalog: () => Promise<void>
  fetchStaffAccounts: () => Promise<void>
  fetchStaffAccountsPage: (params?: StaffListParams) => Promise<void>
  recordPresenceHeartbeat: () => Promise<void>
  fetchPresenceForDay: (id: string, from: string, to: string) => Promise<void>
  fetchStaffKpi: (id: string, from: string, to: string) => Promise<void>
  fetchMyKpi: (from: string, to: string) => Promise<void>
  exportKpiReport: (scope: KpiReportScope, from: string, to: string) => Promise<boolean>
  createStaffAccount: (payload: CreateStaffPayload) => Promise<boolean>
  updateStaffAccount: (id: string, payload: UpdateStaffPayload) => Promise<boolean>
  deactivateStaffAccount: (id: string) => Promise<boolean>
  // Admin đặt lại mật khẩu cho nhân sự (không cần mật khẩu cũ)
  resetStaffPassword: (id: string, newPassword: string) => Promise<boolean>
}

export interface WorkspaceState {
  boards: WorkspaceBoard[]
  paginatedBoards: WorkspaceBoard[]
  pagination: PaginationMeta
  lastPageParams: WorkspaceListParams | null
  membersByWorkspace: Record<string, WorkspaceMemberItem[]>
  // Người dùng sở hữu dữ liệu đang lưu. Khác người đang đăng nhập thì coi như rỗng (tránh lộ dữ liệu giữa các tài khoản)
  ownerId: string | null
  loading: boolean
  listLoading: boolean
  saving: boolean
  loadingMembers: boolean
  error: string | null
  reset: () => void
  fetchWorkspace: (projectId?: string) => Promise<void>
  fetchWorkspacePage: (params?: WorkspaceListParams) => Promise<void>
  createWorkspace: (payload: WorkspaceCreatePayload) => Promise<WorkspaceMeta | null>
  updateWorkspace: (workspaceId: string, payload: WorkspaceUpdatePayload) => Promise<WorkspaceMeta | null>
  archiveWorkspace: (workspaceId: string) => Promise<boolean>
  bulkArchiveWorkspaces: (ids: string[]) => Promise<BulkDeleteResult | null>
  linkProject: (workspaceId: string, projectId: string) => Promise<WorkspaceMeta | null>
  unlinkProject: (workspaceId: string) => Promise<WorkspaceMeta | null>
  fetchMembers: (workspaceId: string) => Promise<WorkspaceMemberItem[]>
  addMember: (
    workspaceId: string,
    payload: { userId: string; role?: WorkspaceMemberRole }
  ) => Promise<boolean>
  addMembersBulk: (
    workspaceId: string,
    members: { userId: string; role?: WorkspaceMemberRole }[]
  ) => Promise<BulkAddMembersResult | null>
  updateMemberRole: (
    workspaceId: string,
    memberId: string,
    role: WorkspaceMemberRole
  ) => Promise<boolean>
  removeMember: (workspaceId: string, memberId: string) => Promise<boolean>
}

export interface BoardState {
  boards: Record<string, Board>
  loading: boolean
  saving: boolean
  error: string | null
  reset: () => void
  fetchBoard: (workspaceId: string) => Promise<Board | null>
  createColumn: (
    workspaceId: string,
    payload: { name: string; isDone?: boolean }
  ) => Promise<boolean>
  updateColumn: (
    workspaceId: string,
    columnId: string,
    payload: { name?: string; isDone?: boolean }
  ) => Promise<boolean>
  reorderColumns: (workspaceId: string, columnIds: string[]) => Promise<boolean>
  deleteColumn: (workspaceId: string, columnId: string) => Promise<boolean>
  setWorkspaceMeta: (workspaceId: string, meta: WorkspaceMeta) => void
  // Cập nhật trạng thái / hạn bàn giao dự án liên kết hiển thị trên đầu trang bảng
  setProjectStatus: (projectId: string, status: ProjectStatus) => void
  setProjectDeadline: (projectId: string, deadline: string | null) => void
}

export interface CardStoreState {
  cardsByWorkspace: Record<string, BoardCardItem[]>
  loadingCards: boolean
  activeCardId: string | null
  comments: CardCommentItem[]
  loadingDetail: boolean
  submitting: boolean
  error: string | null

  reset: () => void
  fetchCards: (workspaceId: string) => Promise<void>
  openCardModal: (workspaceId: string, cardId: string) => Promise<void>
  closeCardModal: () => void
  createCard: (
    workspaceId: string,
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
    workspaceId: string,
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
    workspaceId: string,
    cardId: string,
    payload: { targetColumnId: string; targetIndex?: number; reason?: string }
  ) => Promise<boolean>
  deleteCard: (workspaceId: string, cardId: string) => Promise<boolean>
  addTask: (
    workspaceId: string,
    cardId: string,
    payload: { title: string; assigneeId?: string | null }
  ) => Promise<boolean>
  toggleTaskDone: (
    workspaceId: string,
    cardId: string,
    taskId: string,
    isDone: boolean
  ) => Promise<boolean>
  removeTask: (workspaceId: string, cardId: string, taskId: string) => Promise<boolean>
  addComment: (workspaceId: string, cardId: string, content: string) => Promise<boolean>
}

export interface TicketState {
  paginatedTickets: TicketItem[]
  pagination: PaginationMeta
  lastPageParams: TicketListParams | null
  selectedTicket: TicketItem | null
  loading: boolean
  listLoading: boolean
  submitting: boolean
  error: string | null
  clearError: () => void
  reset: () => void
  fetchTicketsPage: (params?: TicketListParams) => Promise<void>
  fetchTicketById: (id: string) => Promise<TicketItem | null>
  createTicket: (payload: CreateStaffTicketPayload) => Promise<TicketItem | null>
  updateTicketStatus: (
    id: string,
    payload: UpdateTicketStatusPayload
  ) => Promise<TicketItem | null>
  addMessage: (
    id: string,
    payload: { body: string; isInternalNote?: boolean }
  ) => Promise<TicketMessageItem | null>
}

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
  updateTarget: (targetId: string, payload: UpdateRecurringTargetPayload) => Promise<boolean>
  addTargetLog: (targetId: string, payload: CreateTargetLogPayload) => Promise<boolean>
  deleteTargetLog: (targetId: string, logId: string) => Promise<boolean>
  archiveTarget: (targetId: string) => Promise<boolean>
}