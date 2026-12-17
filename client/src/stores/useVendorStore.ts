import { create } from 'zustand'
import { vendorService } from '../services/vendorService'
import { createInitialPagination } from '../types/pagination'
import { getApiErrorMessage } from '../utils/apiError'
import { notifyBulkDeleteResult } from '../utils/bulkDelete'
import type { VendorState } from '../types/store'
import { toast } from 'sonner'

let latestVendorPageRequestId = 0
let latestSupporterPageRequestId = 0

export const useVendorStore = create<VendorState>()((set, get) => ({
  vendors: [],
  supporters: [],
  paginatedVendors: [],
  vendorPagination: createInitialPagination(),
  lastVendorPageParams: null,
  paginatedSupporters: [],
  supporterPagination: createInitialPagination(),
  lastSupporterPageParams: null,
  loading: false,
  vendorListLoading: false,
  supporterListLoading: false,
  error: null,

  reset: () => {
    latestVendorPageRequestId++
    latestSupporterPageRequestId++
    set({
      vendors: [],
      supporters: [],
      paginatedVendors: [],
      vendorPagination: createInitialPagination(),
      lastVendorPageParams: null,
      paginatedSupporters: [],
      supporterPagination: createInitialPagination(),
      lastSupporterPageParams: null,
      loading: false,
      vendorListLoading: false,
      supporterListLoading: false,
      error: null,
    })
  },

  fetchVendorsAndSupporters: async () => {
    try {
      set({ loading: true, error: null })
      const [vendors, supporters] = await Promise.all([
        vendorService.fetchVendors(),
        vendorService.fetchSupporters(),
      ])
      set({ vendors, supporters, loading: false })
    } catch (error) {
      console.error('Lỗi xảy ra khi fetchVendorsAndSupporters:', error)
      set({
        loading: false,
        error: getApiErrorMessage(error, 'Lỗi tải nhà cung cấp / người hỗ trợ'),
      })
    }
  },

  fetchSupporters: async () => {
    try {
      set({ loading: true, error: null })
      const supporters = await vendorService.fetchSupporters()
      set({ supporters, loading: false })
    } catch (error) {
      console.error('Lỗi xảy ra khi fetchSupporters:', error)
      set({
        loading: false,
        error: getApiErrorMessage(error, 'Lỗi tải danh sách người hỗ trợ'),
      })
    }
  },

  fetchVendorsPage: async (params = {}) => {
    const requestId = ++latestVendorPageRequestId
    try {
      set({ vendorListLoading: true, error: null, lastVendorPageParams: params })
      const { data: paginatedVendors, pagination: vendorPagination } =
        await vendorService.fetchVendorsPage(params)
      if (requestId !== latestVendorPageRequestId) return
      set({ paginatedVendors, vendorPagination, vendorListLoading: false })
    } catch (error) {
      if (requestId !== latestVendorPageRequestId) return
      console.error('Lỗi xảy ra khi fetchVendorsPage:', error)
      set({
        vendorListLoading: false,
        error: getApiErrorMessage(error, 'Lỗi tải danh sách nhà cung cấp'),
      })
    }
  },

  fetchSupportersPage: async (params = {}) => {
    const requestId = ++latestSupporterPageRequestId
    try {
      set({ supporterListLoading: true, error: null, lastSupporterPageParams: params })
      const { data: paginatedSupporters, pagination: supporterPagination } =
        await vendorService.fetchSupportersPage(params)
      if (requestId !== latestSupporterPageRequestId) return
      set({ paginatedSupporters, supporterPagination, supporterListLoading: false })
    } catch (error) {
      if (requestId !== latestSupporterPageRequestId) return
      console.error('Lỗi xảy ra khi fetchSupportersPage:', error)
      set({
        supporterListLoading: false,
        error: getApiErrorMessage(error, 'Lỗi tải danh sách người hỗ trợ'),
      })
    }
  },

  fetchVendorById: async (id) => {
    try {
      set({ loading: true, error: null })
      const vendor = await vendorService.fetchVendorById(id)
      set((state) => ({
        vendors: state.vendors.some((v) => v._id === id)
          ? state.vendors.map((v) => (v._id === id ? vendor : v))
          : [vendor, ...state.vendors],
        loading: false,
      }))
      return vendor
    } catch (error) {
      console.error('Lỗi xảy ra khi fetchVendorById:', error)
      set({ loading: false, error: getApiErrorMessage(error, 'Lỗi tải nhà cung cấp') })
      return null
    }
  },

  createVendor: async (payload) => {
    try {
      set({ loading: true, error: null })
      const created = await vendorService.createVendor(payload)
      set((state) => ({ vendors: [created, ...state.vendors], loading: false }))
      const { lastVendorPageParams, lastSupporterPageParams } = get()
      await Promise.all([
        lastVendorPageParams ? get().fetchVendorsPage({ ...lastVendorPageParams, page: 1 }) : null,
        lastSupporterPageParams ? get().fetchSupportersPage(lastSupporterPageParams) : null,
      ])
      toast.success('Đã thêm nhà cung cấp')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi createVendor:', error)
      const message = getApiErrorMessage(error, 'Lỗi thêm nhà cung cấp')
      set({ loading: false, error: message })
      toast.error(message)
      return false
    }
  },

  updateVendor: async (id, payload) => {
    try {
      set({ loading: true, error: null })
      const updated = await vendorService.updateVendor(id, payload)
      set((state) => ({
        vendors: state.vendors.map((v) => (v._id === id ? updated : v)),
        paginatedVendors: state.paginatedVendors.map((v) => (v._id === id ? updated : v)),
        loading: false,
      }))
      const { lastVendorPageParams, lastSupporterPageParams } = get()
      await Promise.all([
        lastVendorPageParams ? get().fetchVendorsPage(lastVendorPageParams) : null,
        lastSupporterPageParams ? get().fetchSupportersPage(lastSupporterPageParams) : null,
      ])
      toast.success('Đã cập nhật nhà cung cấp')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi updateVendor:', error)
      const message = getApiErrorMessage(error, 'Lỗi cập nhật nhà cung cấp')
      set({ loading: false, error: message })
      toast.error(message)
      return false
    }
  },

  deleteVendor: async (id) => {
    try {
      set({ loading: true, error: null })
      await vendorService.deleteVendor(id)
      const {
        lastVendorPageParams,
        lastSupporterPageParams,
        paginatedVendors,
        vendorPagination,
      } = get()
      set((state) => ({
        vendors: state.vendors.filter((v) => v._id !== id),
        paginatedVendors: state.paginatedVendors.filter((v) => v._id !== id),
        loading: false,
      }))
      const currentPage = lastVendorPageParams?.page ?? vendorPagination.page
      const nextPage =
        paginatedVendors.length <= 1 && currentPage > 1 ? currentPage - 1 : currentPage
      await Promise.all([
        lastVendorPageParams
          ? get().fetchVendorsPage({ ...lastVendorPageParams, page: nextPage })
          : null,
        lastSupporterPageParams ? get().fetchSupportersPage(lastSupporterPageParams) : null,
      ])
      toast.success('Đã xóa nhà cung cấp')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi deleteVendor:', error)
      const message = getApiErrorMessage(error, 'Lỗi xóa nhà cung cấp')
      set({ loading: false, error: message })
      toast.error(message)
      return false
    }
  },

  bulkDeleteVendors: async (ids) => {
    try {
      set({ loading: true, error: null })
      const result = await vendorService.bulkDeleteVendors(ids)
      const deletedSet = new Set(result.deletedIds)
      const {
        lastVendorPageParams,
        lastSupporterPageParams,
        paginatedVendors,
        vendorPagination,
      } = get()
      const remainingOnPage = paginatedVendors.filter((v) => !deletedSet.has(v._id)).length
      set((state) => ({
        vendors: state.vendors.filter((v) => !deletedSet.has(v._id)),
        paginatedVendors: state.paginatedVendors.filter((v) => !deletedSet.has(v._id)),
        loading: false,
      }))
      const currentPage = lastVendorPageParams?.page ?? vendorPagination.page
      const nextPage = remainingOnPage === 0 && currentPage > 1 ? currentPage - 1 : currentPage
      await Promise.all([
        lastVendorPageParams
          ? get().fetchVendorsPage({ ...lastVendorPageParams, page: nextPage })
          : null,
        lastSupporterPageParams ? get().fetchSupportersPage(lastSupporterPageParams) : null,
      ])
      notifyBulkDeleteResult(result, `Đã xóa ${result.deletedCount} nhà cung cấp`)
      return result
    } catch (error) {
      console.error('Lỗi xảy ra khi bulkDeleteVendors:', error)
      const message = getApiErrorMessage(error, 'Lỗi xóa hàng loạt nhà cung cấp')
      set({ loading: false, error: message })
      toast.error(message)
      return null
    }
  },

  createSupporter: async (payload) => {
    try {
      set({ loading: true, error: null })
      const created = await vendorService.createSupporter(payload)
      set((state) => ({ supporters: [created, ...state.supporters], loading: false }))
      const lastSupporterParams = get().lastSupporterPageParams
      if (lastSupporterParams) {
        await get().fetchSupportersPage({ ...lastSupporterParams, page: 1 })
      }
      toast.success('Đã thêm người hỗ trợ')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi createSupporter:', error)
      const message = getApiErrorMessage(error, 'Lỗi thêm người hỗ trợ')
      set({ loading: false, error: message })
      toast.error(message)
      return false
    }
  },

  updateSupporter: async (id, payload) => {
    try {
      set({ loading: true, error: null })
      await vendorService.updateSupporter(id, payload)
      const { lastVendorPageParams, lastSupporterPageParams, vendors, supporters } = get()
      await Promise.all([
        vendors.length > 0 || supporters.length > 0 ? get().fetchVendorsAndSupporters() : null,
        lastVendorPageParams ? get().fetchVendorsPage(lastVendorPageParams) : null,
        lastSupporterPageParams ? get().fetchSupportersPage(lastSupporterPageParams) : null,
      ])
      set({ loading: false })
      toast.success('Đã cập nhật người hỗ trợ')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi updateSupporter:', error)
      const message = getApiErrorMessage(error, 'Lỗi cập nhật người hỗ trợ')
      set({ loading: false, error: message })
      toast.error(message)
      return false
    }
  },

  deleteSupporter: async (id) => {
    try {
      set({ loading: true, error: null })
      await vendorService.deleteSupporter(id)
      const { lastSupporterPageParams, paginatedSupporters, supporterPagination } = get()
      set((state) => ({
        supporters: state.supporters.filter((s) => s._id !== id),
        paginatedSupporters: state.paginatedSupporters.filter((s) => s._id !== id),
        loading: false,
      }))
      if (lastSupporterPageParams) {
        const currentPage = lastSupporterPageParams.page ?? supporterPagination.page
        const nextPage =
          paginatedSupporters.length <= 1 && currentPage > 1 ? currentPage - 1 : currentPage
        await get().fetchSupportersPage({ ...lastSupporterPageParams, page: nextPage })
      }
      toast.success('Đã xóa người hỗ trợ')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi deleteSupporter:', error)
      const message = getApiErrorMessage(error, 'Lỗi xóa người hỗ trợ')
      set({ loading: false, error: message })
      toast.error(message)
      return false
    }
  },

  bulkDeleteSupporters: async (ids) => {
    try {
      set({ loading: true, error: null })
      const result = await vendorService.bulkDeleteSupporters(ids)
      const deletedSet = new Set(result.deletedIds)
      const { lastSupporterPageParams, paginatedSupporters, supporterPagination } = get()
      const remainingOnPage = paginatedSupporters.filter((s) => !deletedSet.has(s._id)).length
      set((state) => ({
        supporters: state.supporters.filter((s) => !deletedSet.has(s._id)),
        paginatedSupporters: state.paginatedSupporters.filter((s) => !deletedSet.has(s._id)),
        loading: false,
      }))
      if (lastSupporterPageParams) {
        const currentPage = lastSupporterPageParams.page ?? supporterPagination.page
        const nextPage = remainingOnPage === 0 && currentPage > 1 ? currentPage - 1 : currentPage
        await get().fetchSupportersPage({ ...lastSupporterPageParams, page: nextPage })
      }
      notifyBulkDeleteResult(result, `Đã xóa ${result.deletedCount} người hỗ trợ`)
      return result
    } catch (error) {
      console.error('Lỗi xảy ra khi bulkDeleteSupporters:', error)
      const message = getApiErrorMessage(error, 'Lỗi xóa hàng loạt người hỗ trợ')
      set({ loading: false, error: message })
      toast.error(message)
      return null
    }
  },
}))
