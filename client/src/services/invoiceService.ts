import api from './axios'
import type { Invoice, InvoiceAdjustment } from '../types/invoice'
import type { PaginatedResponse } from '../types/pagination'

export interface InvoiceListParams {
  page?: number
  pageSize?: number
  q?: string
  paymentStatus?: string
}

export const invoiceService = {
  fetchInvoices: async (): Promise<Invoice[]> => {
    const res = await api.get('/invoices', { params: { all: true } })
    return res.data.data
  },

  fetchInvoicesPage: async (
    params: InvoiceListParams
  ): Promise<PaginatedResponse<Invoice>> => {
    const res = await api.get('/invoices', { params })
    return {
      data: res.data.data || [],
      pagination: res.data.pagination,
    }
  },

  updatePaymentStatus: async (
    id: string,
    paymentStatus: Invoice['paymentStatus'],
    reason?: string
  ): Promise<Invoice> => {
    const res = await api.patch(`/invoices/${id}/payment-status`, { paymentStatus, reason })
    return res.data.data
  },

  fetchAdjustments: async (invoiceId: string): Promise<InvoiceAdjustment[]> => {
    const res = await api.get(`/invoices/${invoiceId}`)
    return res.data.data.adjustments || []
  },

  updateAdjustmentPayment: async (
    id: string,
    paymentStatus: Invoice['paymentStatus'],
    reason?: string
  ): Promise<void> => {
    await api.patch(`/invoices/adjustments/${id}/payment-status`, { paymentStatus, reason })
  },
}
