import api from './axios'
import type { Invoice, InvoiceLedger } from '../types/invoice'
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

  fetchLedger: async (invoiceId: string): Promise<InvoiceLedger> => {
    const res = await api.get(`/invoices/${invoiceId}`)
    const { adjustments = [], settlements = [], balance = 0 } = res.data.data
    return { adjustments, settlements, balance }
  },

  createSettlement: async (invoiceId: string, expectedAmount: number, note?: string): Promise<void> => {
    await api.post(`/invoices/${invoiceId}/settlements`, { expectedAmount, note })
  },

  reverseSettlement: async (invoiceId: string, reason: string): Promise<void> => {
    await api.post(`/invoices/${invoiceId}/settlements/reverse`, { reason })
  },
}
