import api from './axios'
import type { Invoice } from '../types/invoice'

export const invoiceService = {
  fetchInvoices: async (): Promise<Invoice[]> => {
    const res = await api.get('/invoices')
    return res.data.data
  },

  updatePaymentStatus: async (
    id: string,
    paymentStatus: Invoice['paymentStatus']
  ): Promise<Invoice> => {
    const res = await api.patch(`/invoices/${id}/payment-status`, { paymentStatus })
    return res.data.data
  },
}
