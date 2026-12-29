import { create } from 'zustand'
import { customerService } from '../services/customerService'
import { createInitialPagination } from '../types/pagination'
import { getApiErrorMessage } from '../utils/apiError'
import { notifyBulkDeleteResult } from '../utils/bulkDelete'
import type { CustomerState } from '../types/store'
import { toast } from 'sonner'

let latestCustomerPageRequestId = 0

export const useCustomerStore = create<CustomerState>()((set, get) => ({
  customers: [],
  paginatedCustomers: [],
  pagination: createInitialPagination(),
  lastPageParams: null,
  selectedCustomer: null,
  loading: false,
  listLoading: false,
  error: null,

  clearError: () => set({ error: null }),
  setSelectedCustomer: (customer) => set({ selectedCustomer: customer }),

  reset: () => {
    latestCustomerPageRequestId++
    set({
      customers: [],
      paginatedCustomers: [],
      pagination: createInitialPagination(),
      lastPageParams: null,
      selectedCustomer: null,
      loading: false,
      listLoading: false,
      error: null,
    })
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

  fetchCustomersPage: async (params = {}) => {
    const requestId = ++latestCustomerPageRequestId
    try {
      set({ listLoading: true, error: null, lastPageParams: params })
      const { data: paginatedCustomers, pagination } =
        await customerService.fetchCustomersPage(params)
      if (requestId !== latestCustomerPageRequestId) return
      set({ paginatedCustomers, pagination, listLoading: false })
    } catch (error) {
      if (requestId !== latestCustomerPageRequestId) return
      console.error('Lỗi xảy ra khi fetchCustomersPage:', error)
      set({
        listLoading: false,
        error: getApiErrorMessage(error, 'Lỗi tải danh sách khách hàng'),
      })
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
      const lastParams = get().lastPageParams
      if (lastParams) {
        await get().fetchCustomersPage({ ...lastParams, page: 1 })
      }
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
      const { selectedCustomer, lastPageParams } = get()
      set((state) => ({
        customers: state.customers.map((c) => (c._id === id ? updated : c)),
        paginatedCustomers: state.paginatedCustomers.map((c) => (c._id === id ? updated : c)),
        selectedCustomer: selectedCustomer?._id === id ? updated : selectedCustomer,
        loading: false,
      }))
      if (lastPageParams) {
        await get().fetchCustomersPage(lastPageParams)
      }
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
      const { selectedCustomer, lastPageParams, paginatedCustomers, pagination } = get()
      set((state) => ({
        customers: state.customers.filter((c) => c._id !== id),
        paginatedCustomers: state.paginatedCustomers.filter((c) => c._id !== id),
        selectedCustomer: selectedCustomer?._id === id ? null : selectedCustomer,
        loading: false,
      }))
      if (lastPageParams) {
        const currentPage = lastPageParams.page ?? pagination.page
        const nextPage =
          paginatedCustomers.length <= 1 && currentPage > 1 ? currentPage - 1 : currentPage
        await get().fetchCustomersPage({ ...lastPageParams, page: nextPage })
      }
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

  bulkDeleteCustomers: async (ids) => {
    try {
      set({ loading: true, error: null })
      const result = await customerService.bulkDeleteCustomers(ids)
      const deletedSet = new Set(result.deletedIds)
      const { selectedCustomer, lastPageParams, paginatedCustomers, pagination } = get()
      const remainingOnPage = paginatedCustomers.filter((c) => !deletedSet.has(c._id)).length
      set((state) => ({
        customers: state.customers.filter((c) => !deletedSet.has(c._id)),
        paginatedCustomers: state.paginatedCustomers.filter((c) => !deletedSet.has(c._id)),
        selectedCustomer:
          selectedCustomer && deletedSet.has(selectedCustomer._id) ? null : selectedCustomer,
        loading: false,
      }))
      if (lastPageParams) {
        const currentPage = lastPageParams.page ?? pagination.page
        const nextPage = remainingOnPage === 0 && currentPage > 1 ? currentPage - 1 : currentPage
        await get().fetchCustomersPage({ ...lastPageParams, page: nextPage })
      }
      notifyBulkDeleteResult(result, `Đã xóa ${result.deletedCount} khách hàng`)
      return result
    } catch (error) {
      console.error('Lỗi xảy ra khi bulkDeleteCustomers:', error)
      const message = getApiErrorMessage(error, 'Lỗi xóa hàng loạt khách hàng')
      set({ loading: false, error: message })
      toast.error(message)
      return null
    }
  },

  grantPortalAccount: async (id, payload) => {
    try {
      set({ loading: true, error: null })
      const updated = await customerService.grantPortalAccount(id, payload)
      set((state) => ({
        customers: state.customers.map((c) => (c._id === id ? updated : c)),
        paginatedCustomers: state.paginatedCustomers.map((c) => (c._id === id ? updated : c)),
        selectedCustomer: state.selectedCustomer?._id === id ? updated : state.selectedCustomer,
        loading: false,
      }))
      toast.success('Đã cấp tài khoản cổng khách hàng')
      return updated
    } catch (error) {
      const message = getApiErrorMessage(error, 'Không thể cấp tài khoản cổng khách hàng')
      set({ loading: false, error: message })
      toast.error(message)
      return null
    }
  },

  resetPortalPassword: async (id, payload) => {
    try {
      set({ loading: true, error: null })
      const { customer: updated } = await customerService.resetPortalPassword(id, payload)
      set((state) => ({
        customers: state.customers.map((c) => (c._id === id ? updated : c)),
        paginatedCustomers: state.paginatedCustomers.map((c) => (c._id === id ? updated : c)),
        selectedCustomer: state.selectedCustomer?._id === id ? updated : state.selectedCustomer,
        loading: false,
      }))
      toast.success('Đã đặt lại mật khẩu cổng khách hàng')
      return true
    } catch (error) {
      const message = getApiErrorMessage(error, 'Không thể đặt lại mật khẩu')
      set({ loading: false, error: message })
      toast.error(message)
      return false
    }
  },

  updatePortalAccountStatus: async (id, portalEnabled) => {
    try {
      set({ loading: true, error: null })
      const { customer: updated } = await customerService.updatePortalAccountStatus(id, portalEnabled)
      set((state) => ({
        customers: state.customers.map((c) => (c._id === id ? updated : c)),
        paginatedCustomers: state.paginatedCustomers.map((c) => (c._id === id ? updated : c)),
        selectedCustomer: state.selectedCustomer?._id === id ? updated : state.selectedCustomer,
        loading: false,
      }))
      toast.success(portalEnabled ? 'Đã mở khóa tài khoản khách hàng' : 'Đã khóa tài khoản khách hàng')
      return true
    } catch (error) {
      const message = getApiErrorMessage(error, 'Không thể cập nhật trạng thái tài khoản')
      set({ loading: false, error: message })
      toast.error(message)
      return false
    }
  },
}))
