import { create } from 'zustand'
import { toast } from 'sonner'
import { invoiceService } from '../services/invoiceService'
import { getApiErrorMessage } from '../utils/apiError'
import type { InvoiceState } from '../types/store'

export const useInvoiceStore = create<InvoiceState>()((set) => ({
  invoices: [],
  loading: false,
  updatingPayment: false,
  error: null,

  clearError: () => set({ error: null }),

  fetchInvoices: async () => {
    try {
      set({ loading: true, error: null })
      const invoices = await invoiceService.fetchInvoices()
      set({ invoices, loading: false })
    } catch (error) {
      console.error('Lỗi xảy ra khi fetchInvoices:', error)
      set({
        loading: false,
        error: getApiErrorMessage(error, 'Lỗi tải danh sách hóa đơn'),
      })
    }
  },

  updatePaymentStatus: async (id, paymentStatus) => {
    try {
      set({ updatingPayment: true, error: null })
      const updated = await invoiceService.updatePaymentStatus(id, paymentStatus)
      set((state) => ({
        invoices: state.invoices.map((invoice) =>
          invoice._id === updated._id ? updated : invoice
        ),
        updatingPayment: false,
      }))
      toast.success('Đã cập nhật trạng thái thanh toán')
      return updated
    } catch (error) {
      console.error('Lỗi xảy ra khi updatePaymentStatus:', error)
      const message = getApiErrorMessage(error, 'Lỗi cập nhật trạng thái thanh toán')
      set({ updatingPayment: false, error: message })
      toast.error(message)
      return null
    }
  },
}))
