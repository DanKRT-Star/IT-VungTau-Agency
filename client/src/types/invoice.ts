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
  paymentStatus: 'UNPAID' | 'PAID'
  paidAt?: string | null
  createdAt: string
}

export interface InvoiceAdjustment {
  _id: string
  adjustmentNumber: string
  issuedAt: string
  reason?: string
  delta: { total: number }
  paymentStatus?: 'UNPAID' | 'PAID'
}
