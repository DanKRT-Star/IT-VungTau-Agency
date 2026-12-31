import { create } from 'zustand'
import { toast } from 'sonner'
import { invoiceService } from '../services/invoiceService'
import { createInitialPagination } from '../types/pagination'
import { getApiErrorMessage } from '../utils/apiError'
import type { InvoiceState } from '../types/store'

let latestInvoiceRequestId = 0

export const useInvoiceStore = create<InvoiceState>()((set, get) => ({
  invoices: [],
  pagination: createInitialPagination(),
  lastPageParams: null,
  loading: false,
  updatingPayment: false,
  error: null,

  clearError: () => set({ error: null }),

  reset: () => {
    latestInvoiceRequestId += 1
    set({
      invoices: [],
      pagination: createInitialPagination(),
      lastPageParams: null,
      loading: false,
      updatingPayment: false,
      error: null,
    })
  },

  fetchInvoices: async (params = {}) => {
    const requestId = ++latestInvoiceRequestId
    try {
      set({ loading: true, error: null, lastPageParams: params })
      const { data: invoices, pagination } = await invoiceService.fetchInvoicesPage(params)
      if (requestId !== latestInvoiceRequestId) return
      set({ invoices, pagination, loading: false })
    } catch (error) {
      if (requestId !== latestInvoiceRequestId) return
      console.error('Lỗi xảy ra khi fetchInvoices:', error)
      set({
        loading: false,
        error: getApiErrorMessage(error, 'Lỗi tải danh sách hóa đơn'),
      })
    }
  },

  updatePaymentStatus: async (id, paymentStatus, reason) => {
    try {
      set({ updatingPayment: true, error: null })
      const updated = await invoiceService.updatePaymentStatus(id, paymentStatus, reason)
      set((state) => ({
        invoices: state.invoices.map((invoice) =>
          invoice._id === updated._id ? updated : invoice
        ),
        updatingPayment: false,
      }))
      const lastParams = get().lastPageParams
      if (lastParams) {
        await get().fetchInvoices(lastParams)
      }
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
