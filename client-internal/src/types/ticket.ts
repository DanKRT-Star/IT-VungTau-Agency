import type { CustomerType, SupportStaff } from './customer'

export type TicketType =
  | 'PROFILE_CHANGE'
  | 'PROJECT_CREATE'
  | 'PROJECT_CANCEL'
  | 'SERVICE_ADD'
  | 'SERVICE_RENEW'
  | 'SERVICE_CANCEL'
  | 'INVOICE_PAYMENT'
  | 'OTHER'

export type InvoicePaymentMethod = 'BANK_TRANSFER' | 'CASH' | 'OTHER'

export interface InvoicePaymentPayload {
  invoiceId: string
  invoiceNumber: string
  projectName?: string
  sourceType?: 'SALE' | 'RENEWAL'
  paymentKind?: 'INVOICE' | 'BALANCE'
  expectedAmount?: number
  amount: number
  paymentMethod: InvoicePaymentMethod
  paidAt: string
  bankName?: string
  senderName?: string
  senderAccountLast4?: string
  transactionRef?: string
  transferNote?: string
  proofUrl?: string
}

export type TicketStatus =
  | 'OPEN'
  | 'IN_REVIEW'
  | 'NEEDS_INFO'
  | 'APPROVED'
  | 'DONE'
  | 'REJECTED'
  | 'CANCELLED'

export interface TicketUserRef {
  _id: string
  displayName: string
  role?: string
}

export interface TicketCustomerRef {
  _id: string
  fullName: string
  phone?: string
  email?: string
  customerType?: CustomerType
  username?: string
  supportStaffIds?: Array<SupportStaff | string>
}

export interface TicketProjectRef {
  _id: string
  projectName: string
  status?: string
  leadId?: string | null
}

export interface ProfileChangePayload {
  changes: Record<string, string>
  previousSnapshot?: Record<string, string>
}

export interface ServiceTicketItemRef {
  serviceName?: string
  packageId?: string
  itemId?: string
  packageName: string
  duration?: number
  durationUnit?: 'MONTH' | 'YEAR'
  estimatedSellingPrice?: number
  estimatedVatRate?: number
  estimatedTotal?: number
}

export interface ServiceTicketPayload {
  hasExistingDomain?: boolean
  domainBaseName?: string
  projectName?: string
  websiteDevFee?: number
  previousStatus?: string
  itemCount?: number
  reason?: string
  action?: 'CANCEL' | 'UNDO_CANCEL'
  items?: ServiceTicketItemRef[]
  estimatedTotal?: number
  priceDisclaimer?: string
  invoiceId?: string
  invoiceNumber?: string
}

export interface TicketMessageItem {
  _id: string
  ticketId: string
  authorType: 'customer' | 'user' | 'system'
  authorName: string
  authorRole?: string | null
  body: string
  isInternalNote: boolean
  createdAt: string
}

export interface TicketItem {
  _id: string
  ticketNumber: string
  type: TicketType
  status: TicketStatus
  title: string
  description: string
  payload:
    | ProfileChangePayload
    | ServiceTicketPayload
    | InvoicePaymentPayload
    | Record<string, unknown>
    | null
  customer: TicketCustomerRef | null
  project: TicketProjectRef | null
  createdByType: 'customer' | 'user'
  createdByUser: TicketUserRef | null
  createdByCustomer: { _id: string; fullName: string } | null
  reviewedBy: TicketUserRef | null
  reviewedAt: string | null
  reviewNote: string
  completedBy: TicketUserRef | null
  completedAt: string | null
  usedAt: string | null
  closedReason: string
  lastActivityAt: string
  createdAt: string
  updatedAt: string
  messages?: TicketMessageItem[]
}

export interface TicketListParams {
  page?: number
  pageSize?: number
  q?: string
  status?: string
  type?: string
  customerId?: string
  projectId?: string
  unused?: boolean
  action?: 'CANCEL' | 'UNDO_CANCEL'
  createdByType?: string
}

export interface CreateStaffTicketPayload {
  type: TicketType
  customerId: string
  projectId?: string
  title: string
  description?: string
  changes?: Record<string, string>
  payload?: Record<string, unknown>
}

export interface UpdateTicketStatusPayload {
  status: TicketStatus
  reason?: string
  reviewNote?: string
}

export interface EligibleInvoiceForTicket {
  _id: string
  invoiceNumber: string
  projectId: string
  projectName: string
  sourceType: 'SALE' | 'RENEWAL'
  issuedAt: string
  total: number
  paymentStatus: 'DRAFT' | 'UNPAID' | 'PAID'
  balance: number
  paymentKind: 'INVOICE' | 'BALANCE'
  expectedAmount: number
  pendingPaymentTicket: {
    _id: string
    ticketNumber: string
    status: TicketStatus
  } | null
}
