import type { AuthUser } from "./auth"
import type { Customer } from "./customer"
import type { ServiceCatalog } from "./service"
import type { Vendor } from "./vendor"
import type { WorkspaceMemberItem } from "./workspace"

// Một lần gia hạn của một gói (giá được lưu lại tại thời điểm gia hạn)
export interface ProjectRenewal {
  _id?: string
  duration: number
  durationUnit: 'MONTH' | 'YEAR'
  costPrice: number
  sellingPrice: number
  vatRate: number
  renewedAt: string
  previousEndDate?: string
  newEndDate?: string
}

export type ProjectStatus = 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'CANCELLED'

// Một lần đổi trạng thái dự án (chỉ admin / lead thấy)
export interface ProjectStatusChange {
  from: ProjectStatus
  to: ProjectStatus
  at: string
  byName?: string
  reason?: string
}

export type ProjectMemberItem = WorkspaceMemberItem

export interface ProjectLinkedWorkspace {
  _id: string
  name: string
}

// Một lần nhắc hạn đã gửi (mốc 30/15/7/3/1 ngày)
export interface ProjectReminderLog {
  milestone: number
  sentAt: string
  sentTo?: string
}

// Giá áp dụng khi gia hạn một gói. CATALOG: giá hiện hành trong danh mục dịch vụ;
// PROJECT_ITEM: dùng giá lúc mua (gói đã bị xóa khỏi danh mục hoặc khác kỳ tính giá)
export interface RenewalPricing {
  costPrice: number
  sellingPrice: number
  vatRate: number
  source: 'CATALOG' | 'PROJECT_ITEM'
}

export interface ProjectServiceItem {
  _id?: string
  serviceId: ServiceCatalog | string
  vendorId: Vendor | string
  packageId?: string | null
  packageName: string
  duration: number
  durationUnit: 'MONTH' | 'YEAR'
  costPrice: number
  sellingPrice: number
  vatRate: number
  isInitial?: boolean
  startDate: string
  endDate?: string
  status?: 'PENDING_PAYMENT' | 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED' | 'RENEWED' | 'CANCELLED'
  reminder30SentAt?: string | null
  reminders?: ProjectReminderLog[]
  // Hủy gói: vẫn chạy đến hết hạn rồi chuyển CANCELLED
  cancelAtEnd?: boolean
  cancelRequestedAt?: string | null
  cancelReason?: string
  renewals?: ProjectRenewal[]
  // Giá hiện hành khi gia hạn gói này (server tính từ danh mục dịch vụ). Chỉ có với Admin/Lead
  renewalPricing?: RenewalPricing
}

export interface ProjectFinancials {
  serviceSellingTotal: number // doanh thu dịch vụ sau giảm giá, gồm VAT
  serviceSellingExVat: number // doanh thu dịch vụ sau giảm giá, chưa VAT
  serviceCostTotal: number // chưa VAT
  vatAmount: number // VAT sau khi phân bổ giảm giá
  discountExVat: number // phần giảm trừ doanh thu chưa VAT
  discountVat: number // phần giảm VAT
  grandTotal: number // khách phải trả (gồm VAT, đã trừ giảm giá)
  estimatedProfit: number // chưa VAT, đã trừ chi phí web và giảm giá chưa VAT
}

export interface ProjectChange {
  detail: string
  reason?: string
}

export interface ProjectHistoryEntry {
  _id?: string
  updatedAt: string
  updatedBy?: string
  summary: string
  changes?: ProjectChange[]
}

// Lưu ý: với thành viên dự án (không phải admin hoặc lead), backend chỉ trả tên, trạng thái,
// khách hàng (fullName) và thông tin kỹ thuật của gói. Các trường giá, tài chính, lịch sử
// KHÔNG có trong dữ liệu. Giao diện phải kiểm tra quyền (utils/projectPermissions.ts)
// trước khi hiển thị các phần đó.
export type ProjectAcceptanceStatus =
  | 'NONE'
  | 'AWAITING_ACCEPTANCE'
  | 'ACCEPTED'
  | 'REVISION_REQUESTED'

export interface ProjectHandover {
  summary?: string
  liveUrl?: string
  previewUrl?: string
  docsUrl?: string
  publicProgressEnabled?: boolean
  deliveredAt?: string | null
  deliveredByName?: string
  acceptanceStatus?: ProjectAcceptanceStatus
  acceptedAt?: string | null
  revisionNote?: string
  revisionRequestedAt?: string | null
  revisionTicketId?: string | null
}

export interface Project {
  _id: string
  customerId: Customer | string
  // Kĩ thuật phụ trách dự án; null với dự án cũ chưa được gán
  leadId?: AuthUser | string | null
  // Thành viên của workspace đang liên kết (rỗng nếu chưa liên kết workspace)
  members?: ProjectMemberItem[]
  // Workspace đang liên kết với dự án (chỉ có ở GET /projects/:id hoặc response chi tiết)
  workspace?: ProjectLinkedWorkspace | null
  projectName: string
  websiteDevCost?: number
  websiteDevFee: number
  discount: number
  status: ProjectStatus
  // Hạn bàn giao dự kiến (tùy chọn)
  deadline?: string | null
  // Thời điểm chuyển sang Hoàn thành
  completedAt?: string | null
  statusHistory?: ProjectStatusChange[]
  // Dự án đang tạm dừng do hệ thống (có gói hết hạn); tự bật lại khi hết gói hết hạn
  autoPaused?: boolean
  handover?: ProjectHandover
  serviceItems: ProjectServiceItem[]
  financials?: ProjectFinancials
  history?: ProjectHistoryEntry[]
  createdAt?: string
  updatedAt?: string
}

// Khớp PROJECT_FIELDS ở backend. KHÔNG có `status`: trạng thái chỉ đổi qua PATCH /projects/:id/status
export interface ProjectCreatePayload {
  customerId: string
  // Chỉ admin gửi; PM tạo dự án thì backend tự gán chính PM đó
  leadId?: string
  projectName: string
  websiteDevFee: number
  websiteDevCost?: number
  discount?: number
  deadline?: string | null
  serviceItems: ProjectServiceItem[]
  createWorkspace?: boolean
  workspaceName?: string
  ticketId?: string
  overrideTicket?: boolean
  overrideReason?: string
}

export type ProjectUpdatePayload = Partial<
  Pick<
    Project,
    'projectName' | 'websiteDevFee' | 'websiteDevCost' | 'discount' | 'deadline' | 'serviceItems'
  >
> & {
  customerId?: string
  leadId?: string | null
  defaultReason?: string
}

export interface AddServiceItemsPayload {
  items: ProjectServiceItem[]
  reason?: string
  ticketId?: string
  overrideTicket?: boolean
  overrideReason?: string
}