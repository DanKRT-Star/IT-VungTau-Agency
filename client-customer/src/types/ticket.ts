import type { PortalReview } from './portal'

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

export interface PortalTicketMessage {
  _id: string
  ticketId: string
  authorType: 'customer' | 'user' | 'system'
  authorName: string
  body: string
  createdAt: string
}

export interface PortalTicket {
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
  project: {
    _id: string
    projectName: string
    status?: string
  } | null
  createdBy: {
    type: 'customer' | 'user'
    displayName: string
  }
  reviewedBy: {
    _id: string
    displayName: string
  } | null
  reviewedAt: string | null
  reviewNote: string
  completedBy?: {
    _id: string
    displayName: string
  } | null
  completedAt: string | null
  closedReason: string
  lastActivityAt: string
  createdAt: string
  updatedAt: string
  messages?: PortalTicketMessage[]
  review?: PortalReview | null
}

export interface PortalTicketListParams {
  page?: number
  pageSize?: number
  q?: string
  status?: string
  type?: string
}

export interface PaginationMeta {
  page: number
  pageSize: number
  total: number
  totalPages: number
}

export interface CreatePortalTicketPayload {
  type: TicketType
  projectId?: string
  title: string
  description?: string
  changes?: Record<string, string>
  payload?: Record<string, unknown>
}

export interface UpdatePortalTicketPayload {
  title?: string
  description?: string
  changes?: Record<string, string>
  payload?: Record<string, unknown>
}
