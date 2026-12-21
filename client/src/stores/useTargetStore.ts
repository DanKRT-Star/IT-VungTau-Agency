// src/stores/useTargetStore.ts
import { create } from 'zustand'
import { toast } from 'sonner'
import { targetService } from '../services/targetService'
import { getApiErrorMessage } from '../utils/apiError'
import type { TargetStoreState } from '../types/store'

// Chỉ nhận kết quả của lần tải mới nhất (đổi tuần / tháng liên tục thì phản hồi cũ không được ghi đè)
let latestTargetsRequestId = 0

export const useTargetStore = create<TargetStoreState>()((set, get) => ({
  frequency: 'WEEKLY',
  periodKey: '',
  items: [],
  staffOptions: [],
  loading: false,
  loadingStaff: false,
  submitting: false,
  error: null,

  reset: () =>
    set({
      frequency: 'WEEKLY',
      periodKey: '',
      items: [],
      staffOptions: [],
      loading: false,
      loadingStaff: false,
      submitting: false,
      error: null,
    }),

  fetchTargets: async (frequency, period) => {
    const targetFreq = frequency ?? get().frequency
    const requestId = ++latestTargetsRequestId
    try {
      set({ loading: true, error: null, frequency: targetFreq })
      const data = await targetService.listTargets(targetFreq, period)
      if (requestId !== latestTargetsRequestId) return
      set({
        frequency: data.frequency,
        periodKey: data.periodKey,
        items: data.items,
        loading: false,
      })
    } catch (error) {
      if (requestId !== latestTargetsRequestId) return
      console.error('Lỗi xảy ra khi fetchTargets:', error)
      const message = getApiErrorMessage(error, 'Lỗi tải chỉ tiêu định kỳ')
      set({ loading: false, error: message })
    }
  },

  fetchStaff: async () => {
    try {
      set({ loadingStaff: true })
      const staffOptions = await targetService.listStaff()
      set({ staffOptions, loadingStaff: false })
    } catch (error) {
      console.error('Lỗi xảy ra khi fetchStaff:', error)
      set({ staffOptions: [], loadingStaff: false })
    }
  },

  createTarget: async (payload) => {
    try {
      set({ submitting: true, error: null })
      await targetService.createTarget(payload)
      const { frequency, periodKey } = get()
      const refreshed = await targetService.listTargets(frequency, periodKey || undefined)
      set({
        items: refreshed.items,
        periodKey: refreshed.periodKey,
        submitting: false,
      })
      toast.success('Đã tạo chỉ tiêu định kỳ')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi createTarget:', error)
      const message = getApiErrorMessage(error, 'Lỗi tạo chỉ tiêu')
      set({ submitting: false, error: message })
      toast.error(message)
      return false
    }
  },

  updateTarget: async (targetId, payload) => {
    try {
      set({ submitting: true, error: null })
      await targetService.updateTarget(targetId, payload)
      const { frequency, periodKey } = get()
      const refreshed = await targetService.listTargets(frequency, periodKey || undefined)
      set({
        items: refreshed.items,
        periodKey: refreshed.periodKey,
        submitting: false,
      })
      toast.success('Đã cập nhật chỉ tiêu')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi updateTarget:', error)
      const message = getApiErrorMessage(error, 'Lỗi cập nhật chỉ tiêu')
      set({ submitting: false, error: message })
      toast.error(message)
      return false
    }
  },

  addTargetLog: async (targetId, payload) => {
    try {
      set({ submitting: true, error: null })
      await targetService.addLog(targetId, {
        ...payload,
        periodKey: payload.periodKey || get().periodKey || undefined,
      })
      const { frequency, periodKey } = get()
      const refreshed = await targetService.listTargets(frequency, periodKey || undefined)
      set({
        items: refreshed.items,
        periodKey: refreshed.periodKey,
        submitting: false,
      })
      toast.success('Đã ghi nhận kết quả')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi addTargetLog:', error)
      const message = getApiErrorMessage(error, 'Lỗi nộp kết quả')
      set({ submitting: false, error: message })
      toast.error(message)
      return false
    }
  },

  deleteTargetLog: async (targetId, logId) => {
    try {
      set({ submitting: true, error: null })
      await targetService.deleteLog(targetId, logId)
      const { frequency, periodKey } = get()
      const refreshed = await targetService.listTargets(frequency, periodKey || undefined)
      set({
        items: refreshed.items,
        periodKey: refreshed.periodKey,
        submitting: false,
      })
      toast.success('Đã xóa lượt nộp')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi deleteTargetLog:', error)
      const message = getApiErrorMessage(error, 'Lỗi xóa lượt nộp')
      set({ submitting: false, error: message })
      toast.error(message)
      return false
    }
  },

  archiveTarget: async (targetId) => {
    try {
      set({ submitting: true, error: null })
      await targetService.archiveTarget(targetId)
      set((state) => ({
        items: state.items.filter((item) => item._id !== targetId),
        submitting: false,
      }))
      toast.success('Đã lưu trữ chỉ tiêu')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi archiveTarget:', error)
      const message = getApiErrorMessage(error, 'Lỗi lưu trữ chỉ tiêu')
      set({ submitting: false, error: message })
      toast.error(message)
      return false
    }
  },
}))