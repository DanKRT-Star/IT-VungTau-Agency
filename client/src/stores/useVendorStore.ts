import { create } from 'zustand'
import { vendorService } from '../services/vendorService'
import { getApiErrorMessage } from '../utils/apiError'
import type { VendorState } from '../types/store'
import { toast } from 'sonner'

export const useVendorStore = create<VendorState>()((set, get) => ({
  vendors: [],
  supporters: [],
  loading: false,
  error: null,

  reset: () => {
    set({ vendors: [], supporters: [], loading: false, error: null })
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
        loading: false,
      }))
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
      set((state) => ({
        vendors: state.vendors.filter((v) => v._id !== id),
        loading: false,
      }))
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

  createSupporter: async (payload) => {
    try {
      set({ loading: true, error: null })
      const created = await vendorService.createSupporter(payload)
      set((state) => ({ supporters: [created, ...state.supporters], loading: false }))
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
      // Tải lại cả vendors, vì vendor đang populate thông tin người hỗ trợ
      await get().fetchVendorsAndSupporters()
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
      set((state) => ({
        supporters: state.supporters.filter((s) => s._id !== id),
        loading: false,
      }))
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

}))
