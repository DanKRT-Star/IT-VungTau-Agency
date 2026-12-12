import { create } from 'zustand'
import { toast } from 'sonner'
import { authService, getAuthErrorMessage } from '../services/authService'
import { staffKpiService } from '../services/staffKpiService'
import { kpiFileName } from '../utils/staffKpi'
import { staffPresenceService } from '../services/staffPresenceService'
import { useAuthStore } from './useAuthStore'
import type { StaffState } from '../types/store'

// Chỉ nhận kết quả của lần gọi KPI mới nhất (đổi kỳ liên tục không bị kết quả cũ ghi đè)
let kpiRequestId = 0
let myKpiRequestId = 0

export const useStaffStore = create<StaffState>()((set, get) => ({
  staffAccounts: [],
  selectedStaff: null,
  presencePeriods: [],
  kpi: null,
  myKpi: null,
  loading: true,
  presenceLoading: false,
  kpiLoading: false,
  myKpiLoading: false,
  exportingKpi: false,
  saving: false,
  busyUserId: null,
  error: null,
  presenceError: null,
  kpiError: null,
  myKpiError: null,

  clearError: () => set({ error: null }),

  recordPresenceHeartbeat: async () => {
    await staffPresenceService.recordHeartbeat()
  },

  fetchStaffAccounts: async () => {
    const token = useAuthStore.getState().accessToken
    if (!token) {
      set({ loading: false, error: 'Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.' })
      return
    }

    try {
      set({ loading: true, error: null })
      const staffAccounts = await authService.getStaffAccounts(token)
      set({ staffAccounts, loading: false })
    } catch (error) {
      console.error('Lỗi xảy ra khi fetchStaffAccounts:', error)
      set({
        loading: false,
        error: getAuthErrorMessage(error, 'Không thể tải danh sách nhân sự.'),
      })
    }
  },

  fetchPresenceForDay: async (id, from, to) => {
    if (!useAuthStore.getState().accessToken) {
      set({ presenceLoading: false, presenceError: 'Phiên đăng nhập không hợp lệ.' })
      return
    }

    const selectedStaff = get().selectedStaff
    set({
      presenceLoading: true,
      presenceError: null,
      ...(selectedStaff?._id !== id ? { selectedStaff: null, presencePeriods: [] } : {}),
    })
    try {
      const { user, periods } = await staffPresenceService.getForDay(id, from, to)
      set((state) => ({
        selectedStaff: user,
        presencePeriods: periods,
        staffAccounts: state.staffAccounts.map((staff) => (staff._id === id ? user : staff)),
        presenceLoading: false,
      }))
    } catch (error) {
      console.error('Lỗi xảy ra khi fetchPresenceForDay:', error)
      set({
        presenceLoading: false,
        presenceError: getAuthErrorMessage(error, 'Không thể tải thời gian online.'),
      })
    }
  },

  fetchStaffKpi: async (id, from, to) => {
    if (!useAuthStore.getState().accessToken) {
      set({ kpiLoading: false, kpiError: 'Phiên đăng nhập không hợp lệ.' })
      return
    }

    const requestId = ++kpiRequestId
    const current = get().kpi
    set({
      kpiLoading: true,
      kpiError: null,
      ...(current && current.user._id !== id ? { kpi: null } : {}),
    })
    try {
      const kpi = await staffKpiService.getForStaff(id, from, to)
      if (requestId !== kpiRequestId) return
      set({ kpi, kpiLoading: false })
    } catch (error) {
      if (requestId !== kpiRequestId) return
      console.error('Lỗi xảy ra khi fetchStaffKpi:', error)
      set({
        kpiLoading: false,
        kpiError: getAuthErrorMessage(error, 'Không thể tải KPI.'),
      })
    }
  },

  fetchMyKpi: async (from, to) => {
    if (!useAuthStore.getState().accessToken) {
      set({ myKpiLoading: false, myKpiError: 'Phiên đăng nhập không hợp lệ.' })
      return
    }
    const requestId = ++myKpiRequestId
    set({ myKpiLoading: true, myKpiError: null })
    try {
      const myKpi = await staffKpiService.getMine(from, to)
      if (requestId !== myKpiRequestId) return
      set({ myKpi, myKpiLoading: false })
    } catch (error) {
      if (requestId !== myKpiRequestId) return
      console.error('Lỗi xảy ra khi fetchMyKpi:', error)
      set({
        myKpiLoading: false,
        myKpiError: getAuthErrorMessage(error, 'Không thể tải KPI.'),
      })
    }
  },

  exportKpiReport: async (scope, from, to) => {
    if (get().exportingKpi) return
    set({ exportingKpi: true })
    try {
      const prefix = scope.type === 'all' ? 'bao-cao-kpi' : 'kpi'
      await staffKpiService.downloadReport(scope, from, to, kpiFileName(prefix, from, to))
      toast.success('Đã xuất báo cáo KPI')
    } catch (error) {
      // Lỗi trả về dạng blob nên không đọc được thông điệp từ server
      console.error('Lỗi xảy ra khi exportKpiReport:', error)
      toast.error('Không thể xuất báo cáo KPI.')
    } finally {
      set({ exportingKpi: false })
    }
  },

  updateStaffAccount: async (id, payload) => {
    const token = useAuthStore.getState().accessToken
    if (!token) {
      set({ error: 'Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.' })
      return false
    }

    try {
      set({ saving: true, error: null })
      const updated = await authService.updateStaffAccount(id, payload, token)
      set((state) => ({
        staffAccounts: state.staffAccounts.map((staff) => (staff._id === id ? updated : staff)),
        selectedStaff: state.selectedStaff?._id === id ? updated : state.selectedStaff,
        saving: false,
      }))
      toast.success('Đã cập nhật tài khoản nhân viên')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi updateStaffAccount:', error)
      const message = getAuthErrorMessage(error, 'Không thể cập nhật tài khoản.')
      set({ saving: false, error: message })
      toast.error(message)
      return false
    }
  },

  deactivateStaffAccount: async (id) => {
    const token = useAuthStore.getState().accessToken
    if (!token) {
      set({ error: 'Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.' })
      return
    }

    try {
      set({ busyUserId: id, error: null })
      const updated = await authService.deactivateStaffAccount(id, token)
      set((state) => ({
        staffAccounts: state.staffAccounts.map((staff) => (staff._id === id ? updated : staff)),
        selectedStaff: state.selectedStaff?._id === id ? updated : state.selectedStaff,
        busyUserId: null,
      }))
      toast.success('Đã vô hiệu hóa tài khoản')
    } catch (error) {
      console.error('Lỗi xảy ra khi deactivateStaffAccount:', error)
      const message = getAuthErrorMessage(error, 'Không thể vô hiệu hóa tài khoản.')
      set({ busyUserId: null, error: message })
      toast.error(message)
    }
  },
}))