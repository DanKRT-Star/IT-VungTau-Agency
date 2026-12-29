import { create } from 'zustand'
import { serviceCatalogService } from '../services/serviceCatalogService'
import { createInitialPagination } from '../types/pagination'
import { getApiErrorMessage } from '../utils/apiError'
import { notifyBulkDeleteResult } from '../utils/bulkDelete'
import type { ServiceState } from '../types/store'
import { toast } from 'sonner'

let latestPackagePageRequestId = 0

export const useServiceStore = create<ServiceState>()((set, get) => ({
  services: [],
  paginatedPackages: [],
  packagePagination: createInitialPagination(),
  lastPackagePageParams: null,
  loading: false,
  packageListLoading: false,
  error: null,

  reset: () => {
    latestPackagePageRequestId++
    set({
      services: [],
      paginatedPackages: [],
      packagePagination: createInitialPagination(),
      lastPackagePageParams: null,
      loading: false,
      packageListLoading: false,
      error: null,
    })
  },

  fetchServices: async () => {
    try {
      set({ loading: true, error: null })
      const services = await serviceCatalogService.fetchServices()
      set({ services, loading: false })
    } catch (error) {
      console.error('Lỗi xảy ra khi fetchServices:', error)
      set({ loading: false, error: getApiErrorMessage(error, 'Lỗi tải danh mục dịch vụ') })
    }
  },

  fetchPackagesPage: async (params = {}) => {
    const requestId = ++latestPackagePageRequestId
    try {
      set({ packageListLoading: true, error: null, lastPackagePageParams: params })
      const { data: paginatedPackages, pagination: packagePagination } =
        await serviceCatalogService.fetchPackagesPage(params)
      if (requestId !== latestPackagePageRequestId) return
      set({ paginatedPackages, packagePagination, packageListLoading: false })
    } catch (error) {
      if (requestId !== latestPackagePageRequestId) return
      console.error('Lỗi xảy ra khi fetchPackagesPage:', error)
      set({
        packageListLoading: false,
        error: getApiErrorMessage(error, 'Lỗi tải bảng giá gói dịch vụ'),
      })
    }
  },

  createService: async (payload) => {
    try {
      set({ loading: true, error: null })
      await serviceCatalogService.createService(payload)
      toast.success('Đã tạo loại dịch vụ')
      // Tải lại để có activeProjectCount cho dịch vụ mới
      await get().fetchServices()
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi createService:', error)
      const message = getApiErrorMessage(error, 'Lỗi tạo loại dịch vụ')
      set({ loading: false, error: message })
      toast.error(message)
      return false
    }
  },

  deleteService: async (id) => {
    try {
      set({ loading: true, error: null })
      await serviceCatalogService.deleteService(id)
      set((state) => ({
        services: state.services.filter((s) => s._id !== id),
        loading: false,
      }))
      toast.success('Đã xóa loại dịch vụ')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi deleteService:', error)
      const message = getApiErrorMessage(error, 'Lỗi xóa loại dịch vụ')
      set({ loading: false, error: message })
      toast.error(message)
      return false
    }
  },

  // Ba hàm gói dưới đây không dùng kết quả trả về, vì API không kèm
  // activeProjectCount; tải lại cả danh sách để số đếm luôn đúng.
  addPackage: async (serviceId, pkg) => {
    try {
      set({ loading: true, error: null })
      await serviceCatalogService.addPackage(serviceId, pkg)
      toast.success('Đã thêm gói dịch vụ')
      await get().fetchServices()
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi addPackage:', error)
      const message = getApiErrorMessage(error, 'Lỗi thêm gói dịch vụ')
      set({ loading: false, error: message })
      toast.error(message)
      return false
    }
  },

  updatePackage: async (serviceId, packageId, pkg) => {
    try {
      set({ loading: true, error: null })
      await serviceCatalogService.updatePackage(serviceId, packageId, pkg)
      toast.success('Đã cập nhật gói dịch vụ')
      const lastParams = get().lastPackagePageParams
      await Promise.all([
        get().fetchServices(),
        lastParams ? get().fetchPackagesPage(lastParams) : null,
      ])
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi updatePackage:', error)
      const message = getApiErrorMessage(error, 'Lỗi cập nhật gói dịch vụ')
      set({ loading: false, error: message })
      toast.error(message)
      return false
    }
  },

  removePackage: async (serviceId, packageId) => {
    try {
      set({ loading: true, error: null })
      await serviceCatalogService.removePackage(serviceId, packageId)
      const { lastPackagePageParams, paginatedPackages, packagePagination } = get()
      toast.success('Đã xóa gói dịch vụ')
      const currentPage = lastPackagePageParams?.page ?? packagePagination.page
      const nextPage =
        paginatedPackages.length <= 1 && currentPage > 1 ? currentPage - 1 : currentPage
      await Promise.all([
        get().fetchServices(),
        lastPackagePageParams
          ? get().fetchPackagesPage({ ...lastPackagePageParams, page: nextPage })
          : null,
      ])
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi removePackage:', error)
      const message = getApiErrorMessage(error, 'Lỗi xóa gói dịch vụ')
      set({ loading: false, error: message })
      toast.error(message)
      return false
    }
  },

  bulkRemovePackages: async (items) => {
    try {
      set({ loading: true, error: null })
      const result = await serviceCatalogService.bulkRemovePackages(items)
      const { lastPackagePageParams, paginatedPackages, packagePagination } = get()
      const deletedSet = new Set(result.deletedIds)
      const remainingOnPage = paginatedPackages.filter((p) => !deletedSet.has(p._id)).length
      const currentPage = lastPackagePageParams?.page ?? packagePagination.page
      const nextPage = remainingOnPage === 0 && currentPage > 1 ? currentPage - 1 : currentPage
      await Promise.all([
        get().fetchServices(),
        lastPackagePageParams
          ? get().fetchPackagesPage({ ...lastPackagePageParams, page: nextPage })
          : null,
      ])
      set({ loading: false })
      notifyBulkDeleteResult(result, `Đã xóa ${result.deletedCount} gói dịch vụ`)
      return result
    } catch (error) {
      console.error('Lỗi xảy ra khi bulkRemovePackages:', error)
      const message = getApiErrorMessage(error, 'Lỗi xóa hàng loạt gói dịch vụ')
      set({ loading: false, error: message })
      toast.error(message)
      return null
    }
  },

}))
