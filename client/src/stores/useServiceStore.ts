import { create } from 'zustand'
import { serviceCatalogService } from '../services/serviceCatalogService'
import { getApiErrorMessage } from '../utils/apiError'
import type { ServiceState } from '../types/store'
import { toast } from 'sonner'

export const useServiceStore = create<ServiceState>()((set, get) => ({
  services: [],
  loading: false,
  error: null,

  reset: () => {
    set({
      services: [],
      loading: false,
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
      await get().fetchServices()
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
      toast.success('Đã xóa gói dịch vụ')
      await get().fetchServices()
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi removePackage:', error)
      const message = getApiErrorMessage(error, 'Lỗi xóa gói dịch vụ')
      set({ loading: false, error: message })
      toast.error(message)
      return false
    }
  },

}))
