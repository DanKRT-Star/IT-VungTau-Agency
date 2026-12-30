import api from './axios'
import type {
  PortalInvoice,
  PortalInvoiceDetail,
  PortalInvoiceListParams,
  PortalInvoiceSummary,
  PortalPaymentAvailability,
  PortalPaymentIntent,
} from '../types/invoice'
import type { PaginationMeta } from '../types/ticket'

export const portalInvoiceService = {
  async fetchSummary(): Promise<PortalInvoiceSummary> {
    const res = await api.get('/portal/invoices/summary')
    return res.data.data
  },

  async fetchInvoices(
    params: PortalInvoiceListParams = {}
  ): Promise<{ data: PortalInvoice[]; pagination: PaginationMeta }> {
    const res = await api.get('/portal/invoices', { params })
    return {
      data: res.data.data || [],
      pagination: res.data.pagination,
    }
  },

  async getInvoiceById(id: string): Promise<PortalInvoiceDetail> {
    const res = await api.get(`/portal/invoices/${id}`)
    return res.data.data
  },

  async fetchPaymentConfig(): Promise<PortalPaymentAvailability> {
    const res = await api.get('/portal/invoices/payment-config')
    return res.data.data
  },

  async createPaymentIntent(id: string): Promise<PortalPaymentIntent> {
    const res = await api.post(`/portal/invoices/${id}/payment-intent`)
    return res.data.data
  },
}
