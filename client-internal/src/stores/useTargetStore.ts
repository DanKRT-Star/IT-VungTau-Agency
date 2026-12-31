// src/stores/useTargetStore.ts
import { create } from 'zustand'
import { toast } from 'sonner'
import { targetService } from '../services/targetService'
import { getApiErrorMessage } from '../utils/apiError'
import type { TargetStoreState } from '../types/store'

// Chỉ nhận kết quả của lần tải mới nhất (đổi tuần / tháng liên tục thì phản hồi cũ không được ghi đè)
let latestTargetsRequestId = 0

const refreshTargetsAfterMutation = async (
  set: (partial: Partial<TargetStoreState>) => void,
  get: () => TargetStoreState,
  successMessage: string
) => {
  const requestId = ++latestTargetsRequestId
  const { frequency, periodKey } = get()
  try {
    const refreshed = await targetService.listTargets(frequency, periodKey || undefined)
    if (requestId === latestTargetsRequestId) {
      set({
        items: refreshed.items,
        periodKey: refreshed.periodKey,
        submitting: false,
      })
    } else {
      set({ submitting: false })
    }
    toast.success(successMessage)
  } catch (refreshError) {
    console.error('Lỗi tải lại chỉ tiêu sau khi cập nhật:', refreshError)
    set({ submitting: false })
    toast.warning(`${successMessage} (chưa tải lại được danh sách mới nhất)`)
  }
}

export const useTargetStore = create<TargetStoreState>()((set, get) => ({
  frequency: 'WEEKLY',
  periodKey: '',
  items: [],
  staffOptions: [],
  loading: false,
  loadingStaff: false,
  submitting: false,
  error: null,

  reset: () => {
    latestTargetsRequestId += 1
    set({
      frequency: 'WEEKLY',
      periodKey: '',
      items: [],
      staffOptions: [],
      loading: false,
      loadingStaff: false,
      submitting: false,
      error: null,
    })
  },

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
    } catch (error) {
      console.error('Lỗi xảy ra khi createTarget:', error)
      const message = getApiErrorMessage(error, 'Lỗi tạo chỉ tiêu')
      set({ submitting: false, error: message })
      toast.error(message)
      return false
    }
    await refreshTargetsAfterMutation(set, get, 'Đã tạo chỉ tiêu định kỳ')
    return true
  },

  updateTarget: async (targetId, payload) => {
    try {
      set({ submitting: true, error: null })
      await targetService.updateTarget(targetId, payload)
    } catch (error) {
      console.error('Lỗi xảy ra khi updateTarget:', error)
      const message = getApiErrorMessage(error, 'Lỗi cập nhật chỉ tiêu')
      set({ submitting: false, error: message })
      toast.error(message)
      return false
    }
    await refreshTargetsAfterMutation(set, get, 'Đã cập nhật chỉ tiêu')
    return true
  },

  addTargetLog: async (targetId, payload) => {
    try {
      set({ submitting: true, error: null })
      await targetService.addLog(targetId, {
        ...payload,
        periodKey: payload.periodKey || get().periodKey || undefined,
      })
    } catch (error) {
      console.error('Lỗi xảy ra khi addTargetLog:', error)
      const message = getApiErrorMessage(error, 'Lỗi nộp kết quả')
      set({ submitting: false, error: message })
      toast.error(message)
      return false
    }
    await refreshTargetsAfterMutation(set, get, 'Đã ghi nhận kết quả')
    return true
  },

  deleteTargetLog: async (targetId, logId) => {
    try {
      set({ submitting: true, error: null })
      await targetService.deleteLog(targetId, logId)
    } catch (error) {
      console.error('Lỗi xảy ra khi deleteTargetLog:', error)
      const message = getApiErrorMessage(error, 'Lỗi xóa lượt nộp')
      set({ submitting: false, error: message })
      toast.error(message)
      return false
    }
    await refreshTargetsAfterMutation(set, get, 'Đã xóa lượt nộp')
    return true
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