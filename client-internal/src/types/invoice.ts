export const INVOICE_STATUS_LABELS = {
  DRAFT: 'Chưa thanh toán',
  UNPAID: 'Chưa thanh toán',
  PAID: 'Đã thanh toán',
  VOID: 'Đã hủy',
} as const

export interface InvoiceItem {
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

export interface Invoice {
  leadId?: string | null
  _id: string
  invoiceNumber: string
  projectId: string
  customerId: string
  sourceType: 'SALE' | 'RENEWAL'
  issuedAt: string
  customerName: string
  customerPhone: string
  customerEmail: string
  customerAddress: string
  projectName: string
  items: InvoiceItem[]
  subtotal: number
  discountAmount: number
  vatAmount: number
  total: number
  paymentStatus: 'DRAFT' | 'UNPAID' | 'PAID' | 'VOID'
  paidAt?: string | null
  sourceTicketId?: string | null
  appliedAt?: string | null
  createdAt: string
  // Chênh lệch sau phiếu điều chỉnh: > 0 còn phải thu, < 0 phải hoàn khách
  balance?: number
}

export interface InvoiceAdjustment {
  _id: string
  adjustmentNumber: string
  issuedAt: string
  reason?: string
  delta: { total: number }
}

export interface InvoiceSettlement {
  _id: string
  amount: number
  note?: string
  reversalOf?: string | null
  createdBy?: { displayName?: string } | null
  createdAt: string
}

export interface InvoiceLedger {
  adjustments: InvoiceAdjustment[]
  settlements: InvoiceSettlement[]
  balance: number
}
