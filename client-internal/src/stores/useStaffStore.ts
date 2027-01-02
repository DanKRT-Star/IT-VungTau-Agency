import { create } from 'zustand'
import { toast } from 'sonner'
import { getAuthErrorMessage } from '../services/authService'
import { staffService } from '../services/staffService'
import { staffKpiService } from '../services/staffKpiService'
import { kpiFileName } from '../utils/staffKpi'
import { staffPresenceService } from '../services/staffPresenceService'
import { createInitialPagination } from '../types/pagination'
import { useAuthStore } from './useAuthStore'
import type { StaffState } from '../types/store'

// Chỉ nhận kết quả của lần gọi KPI / trang mới nhất (đổi kỳ/trang liên tục không bị kết quả cũ ghi đè)
let kpiRequestId = 0
let myKpiRequestId = 0
let staffPageRequestId = 0
let presenceRequestId = 0

export const useStaffStore = create<StaffState>()((set, get) => ({
  staffAccounts: [],
  paginatedStaffAccounts: [],
  pagination: createInitialPagination(),
  lastPageParams: null,
  permissionCatalog: null,
  permissionCatalogLoading: false,
  permissionCatalogError: null,
  selectedStaff: null,
  presencePeriods: [],
  kpi: null,
  myKpi: null,
  loading: false,
  listLoading: false,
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

  reset: () => {
    kpiRequestId += 1
    myKpiRequestId += 1
    staffPageRequestId += 1
    presenceRequestId += 1
    set({
      staffAccounts: [],
      paginatedStaffAccounts: [],
      pagination: createInitialPagination(),
      lastPageParams: null,
      permissionCatalog: null,
      permissionCatalogLoading: false,
      permissionCatalogError: null,
      selectedStaff: null,
      presencePeriods: [],
      kpi: null,
      myKpi: null,
      loading: false,
      listLoading: false,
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
    })
  },

  recordPresenceHeartbeat: async () => {
    await staffPresenceService.recordHeartbeat()
  },

  fetchPermissionCatalog: async () => {
    if (get().permissionCatalog || get().permissionCatalogLoading) return
    try {
      set({ permissionCatalogLoading: true, permissionCatalogError: null })
      const permissionCatalog = await staffService.getPermissionCatalog()
      set({ permissionCatalog, permissionCatalogLoading: false })
    } catch (error) {
      console.error('Lỗi xảy ra khi fetchPermissionCatalog:', error)
      set({
        permissionCatalogLoading: false,
        permissionCatalogError: getAuthErrorMessage(error, 'Không thể tải danh mục quyền.'),
      })
    }
  },

  fetchStaffAccounts: async () => {
    try {
      set({ loading: true, error: null })
      const staffAccounts = await staffService.getStaffAccounts()
      set({ staffAccounts, loading: false })
    } catch (error) {
      console.error('Lỗi xảy ra khi fetchStaffAccounts:', error)
      set({
        loading: false,
        error: getAuthErrorMessage(error, 'Không thể tải danh sách nhân sự.'),
      })
    }
  },

  fetchStaffAccountsPage: async (params = {}) => {
    const requestId = ++staffPageRequestId
    try {
      set({ listLoading: true, error: null, lastPageParams: params })
      const { data: paginatedStaffAccounts, pagination } =
        await staffService.getStaffAccountsPage(params)
      if (requestId !== staffPageRequestId) return
      set({ paginatedStaffAccounts, pagination, listLoading: false })
    } catch (error) {
      if (requestId !== staffPageRequestId) return
      console.error('Lỗi xảy ra khi fetchStaffAccountsPage:', error)
      set({
        listLoading: false,
        error: getAuthErrorMessage(error, 'Không thể tải danh sách nhân sự.'),
      })
    }
  },

  fetchPresenceForDay: async (id, from, to) => {
    if (!useAuthStore.getState().accessToken) {
      set({ presenceLoading: false, presenceError: 'Phiên đăng nhập không hợp lệ.' })
      return
    }

    const requestId = ++presenceRequestId
    const selectedStaff = get().selectedStaff
    set({
      presenceLoading: true,
      presenceError: null,
      ...(selectedStaff?._id !== id ? { selectedStaff: null, presencePeriods: [] } : {}),
    })
    try {
      const { user, periods } = await staffPresenceService.getForDay(id, from, to)
      if (requestId !== presenceRequestId) return
      set((state) => ({
        selectedStaff: user,
        presencePeriods: periods,
        staffAccounts: state.staffAccounts.map((staff) => (staff._id === id ? user : staff)),
        paginatedStaffAccounts: state.paginatedStaffAccounts.map((staff) =>
          staff._id === id ? user : staff
        ),
        presenceLoading: false,
      }))
    } catch (error) {
      if (requestId !== presenceRequestId) return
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
    if (get().exportingKpi) return false
    set({ exportingKpi: true })
    try {
      const prefix = scope.type === 'all' ? 'bao-cao-kpi' : 'kpi'
      await staffKpiService.downloadReport(scope, from, to, kpiFileName(prefix, from, to))
      toast.success('Đã xuất báo cáo KPI')
      return true
    } catch (error) {
      // Lỗi trả về dạng blob nên không đọc được thông điệp từ server
      console.error('Lỗi xảy ra khi exportKpiReport:', error)
      toast.error('Không thể xuất báo cáo KPI.')
      return false
    } finally {
      set({ exportingKpi: false })
    }
  },

  createStaffAccount: async (payload) => {
    try {
      set({ saving: true, error: null })
      await staffService.createStaffAccount(payload)
      toast.success('Đã cấp tài khoản nhân viên')
      const lastParams = get().lastPageParams
      if (lastParams) {
        await get().fetchStaffAccountsPage({ ...lastParams, page: 1 })
      }
      if (get().staffAccounts.length > 0) {
        await get().fetchStaffAccounts()
      }
      set({ saving: false })
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi createStaffAccount:', error)
      const message = getAuthErrorMessage(error, 'Không thể cấp tài khoản')
      set({ saving: false, error: message })
      toast.error(message)
      return false
    }
  },

  updateStaffAccount: async (id, payload) => {
    try {
      set({ saving: true, error: null })
      const updated = await staffService.updateStaffAccount(id, payload)
      set((state) => ({
        staffAccounts: state.staffAccounts.map((staff) => (staff._id === id ? updated : staff)),
        paginatedStaffAccounts: state.paginatedStaffAccounts.map((staff) =>
          staff._id === id ? updated : staff
        ),
        selectedStaff: state.selectedStaff?._id === id ? updated : state.selectedStaff,
        saving: false,
      }))
      const lastParams = get().lastPageParams
      if (lastParams) {
        await get().fetchStaffAccountsPage(lastParams)
      }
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
    try {
      set({ busyUserId: id, error: null })
      const updated = await staffService.deactivateStaffAccount(id)
      set((state) => ({
        staffAccounts: state.staffAccounts.map((staff) => (staff._id === id ? updated : staff)),
        paginatedStaffAccounts: state.paginatedStaffAccounts.map((staff) =>
          staff._id === id ? updated : staff
        ),
        selectedStaff: state.selectedStaff?._id === id ? updated : state.selectedStaff,
        busyUserId: null,
      }))
      toast.success('Đã vô hiệu hóa tài khoản')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi deactivateStaffAccount:', error)
      const message = getAuthErrorMessage(error, 'Không thể vô hiệu hóa tài khoản.')
      set({ busyUserId: null, error: message })
      toast.error(message)
      return false
    }
  },

  // Admin đặt lại mật khẩu cho nhân sự. Danh sách không đổi (không có trường mật khẩu) nên không cần tải lại.
  resetStaffPassword: async (id, newPassword) => {
    try {
      set({ saving: true, error: null })
      await staffService.resetPassword(id, newPassword)
      set({ saving: false })
      toast.success('Đã đặt lại mật khẩu')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi resetStaffPassword:', error)
      const message = getAuthErrorMessage(error, 'Không thể đặt lại mật khẩu.')
      set({ saving: false, error: message })
      toast.error(message)
      return false
    }
  },
}))