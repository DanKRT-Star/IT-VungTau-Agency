import { create } from 'zustand'
import { customerService } from '../services/customerService'
import { getApiErrorMessage } from '../utils/apiError'
import type { CustomerState } from '../types/store'
import { toast } from 'sonner'

export const useCustomerStore = create<CustomerState>()((set, get) => ({
  customers: [],
  selectedCustomer: null,
  loading: false,
  error: null,

  setSelectedCustomer: (customer) => set({ selectedCustomer: customer }),

  reset: () => {
    set({ customers: [], selectedCustomer: null, loading: false, error: null })
  },

  fetchCustomers: async () => {
    try {
      set({ loading: true, error: null })
      const customers = await customerService.fetchCustomers()
      set({ customers, loading: false })
    } catch (error) {
      console.error('Lỗi xảy ra khi fetchCustomers:', error)
      set({ loading: false, error: getApiErrorMessage(error, 'Lỗi tải danh sách khách hàng') })
    }
  },

  fetchCustomerById: async (id) => {
    try {
      set({ loading: true, error: null })
      const customer = await customerService.getCustomerById(id)
      set((state) => ({
        selectedCustomer: customer,
        customers: state.customers.some((c) => c._id === id)
          ? state.customers.map((c) => (c._id === id ? customer : c))
          : [customer, ...state.customers],
        loading: false,
      }))
      return customer
    } catch (error) {
      console.error('Lỗi xảy ra khi fetchCustomerById:', error)
      set({ loading: false, error: getApiErrorMessage(error, 'Lỗi tải thông tin khách hàng') })
      return null
    }
  },

  createCustomer: async (payload) => {
    try {
      set({ loading: true, error: null })
      const created = await customerService.createCustomer(payload)
      set((state) => ({ customers: [created, ...state.customers], loading: false }))
      toast.success('Đã thêm khách hàng')
      return created
    } catch (error) {
      console.error('Lỗi xảy ra khi createCustomer:', error)
      const message = getApiErrorMessage(error, 'Lỗi thêm khách hàng')
      set({ loading: false, error: message })
      toast.error(message)
      return null
    }
  },

  updateCustomer: async (id, payload) => {
    try {
      set({ loading: true, error: null })
      const updated = await customerService.updateCustomer(id, payload)
      const { selectedCustomer } = get()
      set((state) => ({
        customers: state.customers.map((c) => (c._id === id ? updated : c)),
        selectedCustomer: selectedCustomer?._id === id ? updated : selectedCustomer,
        loading: false,
      }))
      toast.success('Đã cập nhật khách hàng')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi updateCustomer:', error)
      const message = getApiErrorMessage(error, 'Lỗi cập nhật khách hàng')
      set({ loading: false, error: message })
      toast.error(message)
      return false
    }
  },

  deleteCustomer: async (id) => {
    try {
      set({ loading: true, error: null })
      await customerService.deleteCustomer(id)
      const { selectedCustomer } = get()
      set((state) => ({
        customers: state.customers.filter((c) => c._id !== id),
        selectedCustomer: selectedCustomer?._id === id ? null : selectedCustomer,
        loading: false,
      }))
      toast.success('Đã xóa khách hàng')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi deleteCustomer:', error)
      const message = getApiErrorMessage(error, 'Lỗi xóa khách hàng')
      set({ loading: false, error: message })
      toast.error(message)
      return false
    }
  },

}))
