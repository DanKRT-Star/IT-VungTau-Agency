import type { TicketStatus } from './ticket'

export type PortalInvoiceStatus = 'DRAFT' | 'UNPAID' | 'PAID' | 'VOID'

export const PORTAL_INVOICE_STATUS_META: Record<
  PortalInvoiceStatus,
  { label: string; className: string }
> = {
  DRAFT: {
    label: 'Chưa thanh toán',
    className: 'border-warning/30 bg-warning/10 text-warning',
  },
  UNPAID: {
    label: 'Chưa thanh toán',
    className: 'border-warning/30 bg-warning/10 text-warning',
  },
  PAID: {
    label: 'Đã thanh toán',
    className: 'border-success/30 bg-success/10 text-success',
  },
  VOID: {
    label: 'Đã hủy',
    className: 'border-line bg-subtle text-fg-muted',
  },
}

export interface PortalInvoiceItem {
  description: string
  quantity: number
  unit: string
  unitPrice: number
  vatRate: number
  subtotal: number
  discountAmount: number
  vatAmount: number
  total: number
  periodStart?: string | null
  periodEnd?: string | null
}

export interface PortalPendingPaymentTicket {
  _id: string
  ticketNumber: string
  status: TicketStatus
}

export interface PortalInvoiceAdjustment {
  _id: string
  adjustmentNumber: string
  issuedAt: string
  reason?: string
  delta: { total: number }
}

export interface PortalInvoiceSettlement {
  _id: string
  amount: number
  note?: string
  createdAt: string
}

export interface PortalInvoice {
  _id: string
  invoiceNumber: string
  projectId: string
  projectName: string
  sourceType: 'SALE' | 'RENEWAL'
  issuedAt: string
  customerName: string
  customerPhone: string
  customerEmail: string
  customerAddress: string
  items: PortalInvoiceItem[]
  subtotal: number
  discountAmount: number
  vatAmount: number
  total: number
  paymentStatus: PortalInvoiceStatus
  paidAt?: string | null
  createdAt: string
  balance: number
  pendingActionType?: 'SERVICE_RENEW' | 'SERVICE_ADD' | null
  pendingActionApplied?: boolean
  pendingPaymentTicket: PortalPendingPaymentTicket | null
}

export interface PortalInvoiceDetail extends PortalInvoice {
  adjustments: PortalInvoiceAdjustment[]
  settlements: PortalInvoiceSettlement[]
}

export interface PortalInvoiceSummary {
  totalInvoices: number
  unpaidCount: number
  paidCount: number
  voidCount: number
  unpaidAmount: number
}

export interface PortalInvoiceListParams {
  page?: number
  pageSize?: number
  q?: string
  paymentStatus?: string
}

export interface PortalBankInfo {
  bankName: string
  bankBin?: string
  accountNo: string
  accountName: string
}

export interface PortalPaymentAvailability {
  autoQrConfigured: boolean
  autoQrEnabled: boolean
  monthKey: string
  monthlyUsed: number
  monthlyLimit: number
  remaining: number
  disabledReason: string
  dynamicBank: PortalBankInfo | null
  staticBank: PortalBankInfo
}

export interface PortalPaymentIntent {
  paymentCode: string
  paymentKind: 'INVOICE' | 'BALANCE'
  expectedAmount: number
  invoiceNumber: string
  bankName: string
  bankBin: string
  accountNo: string
  accountName: string
  vietqrPayload: string
  availability: PortalPaymentAvailability
}
