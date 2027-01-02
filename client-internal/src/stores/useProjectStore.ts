import { create } from 'zustand'
import { projectService } from '../services/projectService'
import { useBoardStore } from './useBoardStore'
import { createInitialPagination } from '../types/pagination'
import { getApiErrorMessage } from '../utils/apiError'
import { notifyBulkDeleteResult } from '../utils/bulkDelete'
import type { ProjectState } from '../types/store'
import type { Project } from '../types/project'
import { toast } from 'sonner'

// Gia hạn / hủy gói có thể làm backend tự đổi trạng thái dự án: đồng bộ sang bảng công việc
const syncBoardStatus = (project: Project) =>
  useBoardStore.getState().setProjectStatus(project._id, project.status)

let latestProjectPageRequestId = 0

// Không dùng persist: danh sách dự án chứa giá vốn, lợi nhuận và phụ thuộc vào quyền của người
// đang đăng nhập, nên không lưu vào localStorage (tránh lộ dữ liệu khi đổi tài khoản trên cùng trình duyệt).
export const useProjectStore = create<ProjectState>()((set, get) => ({
  projects: [],
  paginatedProjects: [],
  pagination: createInitialPagination(),
  lastPageParams: null,
  loading: false,
  listLoading: false,
  reminderLoading: false,
  lastReminderMessage: null,
  error: null,

  reset: () => {
    latestProjectPageRequestId++
    set({
      projects: [],
      paginatedProjects: [],
      pagination: createInitialPagination(),
      lastPageParams: null,
      loading: false,
      listLoading: false,
      reminderLoading: false,
      lastReminderMessage: null,
      error: null,
    })
  },

  fetchProjects: async () => {
    try {
      set({ loading: true, error: null })
      const projects = await projectService.fetchProjects()
      set({ projects, loading: false })
    } catch (error) {
      console.error('Lỗi xảy ra khi fetchProjects:', error)
      set({ loading: false, error: getApiErrorMessage(error, 'Lỗi tải danh sách dự án') })
    }
  },

  fetchProjectsPage: async (params = {}) => {
    const requestId = ++latestProjectPageRequestId
    try {
      set({ listLoading: true, error: null, lastPageParams: params })
      const { data: paginatedProjects, pagination } =
        await projectService.fetchProjectsPage(params)
      if (requestId !== latestProjectPageRequestId) return
      set({ paginatedProjects, pagination, listLoading: false })
    } catch (error) {
      if (requestId !== latestProjectPageRequestId) return
      console.error('Lỗi xảy ra khi fetchProjectsPage:', error)
      set({ listLoading: false, error: getApiErrorMessage(error, 'Lỗi tải danh sách dự án') })
    }
  },

  // Lấy chi tiết và cập nhật vào danh sách (thêm mới nếu chưa có) để trang chi tiết đọc từ store
  fetchProjectById: async (id) => {
    if (!id) return null
    try {
      set({ loading: true, error: null })
      const project = await projectService.fetchProjectById(id)
      set((state) => ({
        projects: state.projects.some((p) => p._id === id)
          ? state.projects.map((p) => (p._id === id ? project : p))
          : [project, ...state.projects],
        paginatedProjects: state.paginatedProjects.map((p) => (p._id === id ? project : p)),
        loading: false,
      }))
      return project
    } catch (error) {
      console.error('Lỗi xảy ra khi fetchProjectById:', error)
      set({ loading: false, error: getApiErrorMessage(error, 'Lỗi tải dự án') })
      return null
    }
  },

  // Backend trả về dự án đã populate kèm financials, thay thẳng vào danh sách
  createProject: async (payload) => {
    try {
      set({ loading: true, error: null })
      const created = await projectService.createProject(payload)
      set((state) => ({ projects: [created, ...state.projects], loading: false }))
      const lastParams = get().lastPageParams
      if (lastParams) {
        await get().fetchProjectsPage({ ...lastParams, page: 1 })
      }
      toast.success('Đã tạo dự án')
      return created
    } catch (error) {
      console.error('Lỗi xảy ra khi createProject:', error)
      const message = getApiErrorMessage(error, 'Lỗi tạo dự án')
      set({ loading: false, error: message })
      toast.error(message)
      return null
    }
  },

  updateProject: async (id, payload) => {
    try {
      set({ loading: true, error: null })
      const updated = await projectService.updateProject(id, payload)
      set((state) => ({
        projects: state.projects.map((p) => (p._id === id ? updated : p)),
        paginatedProjects: state.paginatedProjects.map((p) => (p._id === id ? updated : p)),
        loading: false,
      }))
      const lastParams = get().lastPageParams
      if (lastParams) {
        await get().fetchProjectsPage(lastParams)
      }
      syncBoardStatus(updated)
      toast.success('Đã cập nhật dự án')
      return updated
    } catch (error) {
      console.error('Lỗi xảy ra khi updateProject:', error)
      const message = getApiErrorMessage(error, 'Lỗi cập nhật dự án')
      set({ loading: false, error: message })
      toast.error(message)
      return null
    }
  },

  deleteProject: async (id) => {
    try {
      set({ loading: true, error: null })
      await projectService.deleteProject(id)
      const { lastPageParams, paginatedProjects, pagination } = get()
      set((state) => ({
        projects: state.projects.filter((p) => p._id !== id),
        paginatedProjects: state.paginatedProjects.filter((p) => p._id !== id),
        loading: false,
      }))
      if (lastPageParams) {
        const currentPage = lastPageParams.page ?? pagination.page
        const nextPage =
          paginatedProjects.length <= 1 && currentPage > 1 ? currentPage - 1 : currentPage
        await get().fetchProjectsPage({ ...lastPageParams, page: nextPage })
      }
      toast.success('Đã xóa dự án')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi deleteProject:', error)
      const message = getApiErrorMessage(error, 'Lỗi xóa dự án')
      set({ loading: false, error: message })
      toast.error(message)
      return false
    }
  },

  bulkDeleteProjects: async (ids) => {
    try {
      set({ loading: true, error: null })
      const result = await projectService.bulkDeleteProjects(ids)
      const deletedSet = new Set(result.deletedIds)
      const { lastPageParams, paginatedProjects, pagination } = get()
      const remainingOnPage = paginatedProjects.filter((p) => !deletedSet.has(p._id)).length
      set((state) => ({
        projects: state.projects.filter((p) => !deletedSet.has(p._id)),
        paginatedProjects: state.paginatedProjects.filter((p) => !deletedSet.has(p._id)),
        loading: false,
      }))
      if (lastPageParams) {
        const currentPage = lastPageParams.page ?? pagination.page
        const nextPage = remainingOnPage === 0 && currentPage > 1 ? currentPage - 1 : currentPage
        await get().fetchProjectsPage({ ...lastPageParams, page: nextPage })
      }
      notifyBulkDeleteResult(result, `Đã xóa ${result.deletedCount} dự án`)
      return result
    } catch (error) {
      console.error('Lỗi xảy ra khi bulkDeleteProjects:', error)
      const message = getApiErrorMessage(error, 'Lỗi xóa hàng loạt dự án')
      set({ loading: false, error: message })
      toast.error(message)
      return null
    }
  },

  runExpirationReminders: async () => {
    try {
      set({ reminderLoading: true, error: null })
      const message = await projectService.runExpirationReminders()
      const lastParams = get().lastPageParams
      await Promise.all([
        get().projects.length > 0 ? get().fetchProjects() : null,
        lastParams ? get().fetchProjectsPage(lastParams) : null,
      ])
      set({ lastReminderMessage: message, reminderLoading: false })
      toast.success(message || 'Đã chạy nhắc hạn')
    } catch (error) {
      console.error('Lỗi xảy ra khi runExpirationReminders:', error)
      const message = getApiErrorMessage(error, 'Lỗi gửi email nhắc hạn')
      set({
        reminderLoading: false,
        error: message,
      })
      toast.error(message)
    }
  },

  addServiceItems: async (projectId, payload) => {
    try {
      set({ loading: true, error: null })
      const { project: updated, invoice } = await projectService.addServiceItems(projectId, payload)
      set((state) => ({
        projects: state.projects.map((p) => (p._id === projectId ? updated : p)),
        paginatedProjects: state.paginatedProjects.map((p) => (p._id === projectId ? updated : p)),
        loading: false,
      }))
      syncBoardStatus(updated)
      toast.success(
        invoice
          ? `Đã xuất hóa đơn ${invoice.invoiceNumber}. Gói sẽ tự động thêm sau khi thanh toán.`
          : 'Đã thêm gói dịch vụ mới'
      )
      return updated
    } catch (error) {
      console.error('Lỗi xảy ra khi addServiceItems:', error)
      const message = getApiErrorMessage(error, 'Lỗi thêm gói dịch vụ mới')
      set({ loading: false, error: message })
      toast.error(message)
      return null
    }
  },

  renewServiceItem: async (projectId, itemId, payload) => {
    try {
      set({ loading: true, error: null })
      const { project: updated, invoice } = await projectService.renewServiceItem(
        projectId,
        itemId,
        payload
      )
      set((state) => ({
        projects: state.projects.map((p) => (p._id === projectId ? updated : p)),
        paginatedProjects: state.paginatedProjects.map((p) => (p._id === projectId ? updated : p)),
        loading: false,
      }))
      syncBoardStatus(updated)
      toast.success(
        invoice
          ? `Đã xuất hóa đơn ${invoice.invoiceNumber}. Gói sẽ tự động gia hạn sau khi thanh toán.`
          : 'Đã gia hạn gói dịch vụ'
      )
      return updated
    } catch (error) {
      console.error('Lỗi xảy ra khi renewServiceItem:', error)
      const message = getApiErrorMessage(error, 'Lỗi gia hạn gói dịch vụ')
      set({ loading: false, error: message })
      toast.error(message)
      return null
    }
  },

  removeItemRenewal: async (projectId, itemId, renewalId, payload) => {
    try {
      set({ loading: true, error: null })
      const updated = await projectService.removeItemRenewal(projectId, itemId, renewalId, payload)
      set((state) => ({
        projects: state.projects.map((p) => (p._id === projectId ? updated : p)),
        paginatedProjects: state.paginatedProjects.map((p) => (p._id === projectId ? updated : p)),
        loading: false,
      }))
      syncBoardStatus(updated)
      toast.success('Đã xóa lần gia hạn')
      return updated
    } catch (error) {
      console.error('Lỗi xảy ra khi removeItemRenewal:', error)
      const message = getApiErrorMessage(error, 'Lỗi xóa lần gia hạn')
      set({ loading: false, error: message })
      toast.error(message)
      return null
    }
  },

  renewServiceItems: async (projectId, payload) => {
    try {
      set({ loading: true, error: null })
      const { project: updated, invoice } = await projectService.renewServiceItems(projectId, payload)
      set((state) => ({
        projects: state.projects.map((p) => (p._id === projectId ? updated : p)),
        paginatedProjects: state.paginatedProjects.map((p) => (p._id === projectId ? updated : p)),
        loading: false,
      }))
      syncBoardStatus(updated)
      toast.success(
        invoice
          ? `Đã xuất hóa đơn ${invoice.invoiceNumber}. Các gói sẽ tự động gia hạn sau khi thanh toán.`
          : 'Đã gia hạn các gói dịch vụ'
      )
      return updated
    } catch (error) {
      console.error('Lỗi xảy ra khi renewServiceItems:', error)
      const message = getApiErrorMessage(error, 'Lỗi gia hạn các gói dịch vụ')
      set({ loading: false, error: message })
      toast.error(message)
      return null
    }
  },

  cancelServiceItem: async (projectId, itemId, payload) => {
    try {
      set({ loading: true, error: null })
      const updated = await projectService.cancelServiceItem(projectId, itemId, payload)
      set((state) => ({
        projects: state.projects.map((p) => (p._id === projectId ? updated : p)),
        paginatedProjects: state.paginatedProjects.map((p) => (p._id === projectId ? updated : p)),
        loading: false,
      }))
      syncBoardStatus(updated)
      // Gói đã hết hạn được hủy ngay; gói đang chạy chỉ ghi nhận yêu cầu hủy
      const cancelled = updated.serviceItems.find((i) => i._id === itemId)
      toast.success(
        cancelled?.status === 'CANCELLED' ? 'Đã xác nhận hủy gói' : 'Đã gửi yêu cầu hủy gói'
      )
      return updated
    } catch (error) {
      console.error('Lỗi xảy ra khi cancelServiceItem:', error)
      const message = getApiErrorMessage(error, 'Lỗi hủy gói dịch vụ')
      set({ loading: false, error: message })
      toast.error(message)
      return null
    }
  },

  undoCancelServiceItem: async (projectId, itemId, payload) => {
    try {
      set({ loading: true, error: null })
      const updated = await projectService.undoCancelServiceItem(projectId, itemId, payload)
      set((state) => ({
        projects: state.projects.map((p) => (p._id === projectId ? updated : p)),
        paginatedProjects: state.paginatedProjects.map((p) => (p._id === projectId ? updated : p)),
        loading: false,
      }))
      syncBoardStatus(updated)
      toast.success('Đã bỏ yêu cầu hủy gói')
      return updated
    } catch (error) {
      console.error('Lỗi xảy ra khi undoCancelServiceItem:', error)
      const message = getApiErrorMessage(error, 'Lỗi bỏ yêu cầu hủy gói')
      set({ loading: false, error: message })
      toast.error(message)
      return null
    }
  },

  updateProjectDeadline: async (projectId, deadline) => {
    try {
      const result = await projectService.updateProjectDeadline(projectId, deadline)
      set((state) => ({
        projects: state.projects.map((p) =>
          p._id === projectId ? { ...p, deadline: result.deadline } : p
        ),
        paginatedProjects: state.paginatedProjects.map((p) =>
          p._id === projectId ? { ...p, deadline: result.deadline } : p
        ),
      }))
      useBoardStore.getState().setProjectDeadline(projectId, result.deadline)
      toast.success(result.deadline ? 'Đã cập nhật hạn bàn giao' : 'Đã xóa hạn bàn giao')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi updateProjectDeadline:', error)
      toast.error(getApiErrorMessage(error, 'Lỗi cập nhật hạn bàn giao'))
      return false
    }
  },

  // Chỉ đổi trạng thái (và lịch sử) nên cập nhật tại chỗ, không tải lại cả dự án.
  // Không bật cờ loading chung: giao diện đổi trạng thái tự quản lý trạng thái đang gửi.
  updateProjectStatus: async (projectId, payload) => {
    try {
      const result = await projectService.updateProjectStatus(projectId, payload)
      set((state) => ({
        projects: state.projects.map((p) =>
          p._id === projectId
            ? { ...p, status: result.status, completedAt: result.completedAt }
            : p
        ),
        paginatedProjects: state.paginatedProjects.map((p) =>
          p._id === projectId
            ? { ...p, status: result.status, completedAt: result.completedAt }
            : p
        ),
      }))
      useBoardStore.getState().setProjectStatus(projectId, result.status)
      toast.success('Đã cập nhật trạng thái dự án')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi updateProjectStatus:', error)
      toast.error(getApiErrorMessage(error, 'Lỗi cập nhật trạng thái dự án'))
      return false
    }
  },
}))