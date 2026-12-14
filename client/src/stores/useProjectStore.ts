import { create } from 'zustand'
import { projectService } from '../services/projectService'
import { useBoardStore } from './useBoardStore'
import { getApiErrorMessage } from '../utils/apiError'
import type { ProjectState } from '../types/store'
import type { Project } from '../types/project'
import { toast } from 'sonner'

// Gia hạn / hủy gói có thể làm backend tự đổi trạng thái dự án: đồng bộ sang bảng công việc
const syncBoardStatus = (project: Project) =>
  useBoardStore.getState().setProjectStatus(project._id, project.status)

// Không dùng persist: danh sách dự án chứa giá vốn, lợi nhuận và phụ thuộc vào quyền của người
// đang đăng nhập, nên không lưu vào localStorage (tránh lộ dữ liệu khi đổi tài khoản trên cùng trình duyệt).
export const useProjectStore = create<ProjectState>()(
    (set, get) => ({
      projects: [],
      loading: false,
      reminderLoading: false,
      lastReminderMessage: null,
      error: null,

      reset: () => {
        set({
          projects: [],
          loading: false,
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
            loading: false,
          }))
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
          set((state) => ({
            projects: state.projects.filter((p) => p._id !== id),
            loading: false,
          }))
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

      runExpirationReminders: async () => {
        try {
          set({ reminderLoading: true, error: null })
          const message = await projectService.runExpirationReminders()
          await get().fetchProjects()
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

      renewServiceItem: async (projectId, itemId, payload) => {
        try {
          set({ loading: true, error: null })
          const updated = await projectService.renewServiceItem(projectId, itemId, payload)
          set((state) => ({
            projects: state.projects.map((p) => (p._id === projectId ? updated : p)),
            loading: false,
          }))
          syncBoardStatus(updated)
          toast.success('Đã gia hạn gói dịch vụ')
          return updated
        } catch (error) {
          console.error('Lỗi xảy ra khi renewServiceItem:', error)
          const message = getApiErrorMessage(error, 'Lỗi gia hạn gói dịch vụ')
          set({ loading: false, error: message })
          toast.error(message)
          return null
        }
      },

      renewServiceItems: async (projectId, payload) => {
        try {
          set({ loading: true, error: null })
          const updated = await projectService.renewServiceItems(projectId, payload)
          set((state) => ({
            projects: state.projects.map((p) => (p._id === projectId ? updated : p)),
            loading: false,
          }))
          syncBoardStatus(updated)
          toast.success('Đã gia hạn các gói dịch vụ')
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

      undoCancelServiceItem: async (projectId, itemId) => {
        try {
          set({ loading: true, error: null })
          const updated = await projectService.undoCancelServiceItem(projectId, itemId)
          set((state) => ({
            projects: state.projects.map((p) => (p._id === projectId ? updated : p)),
            loading: false,
          }))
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

      addProjectMember: async (projectId: string, payload: { userId: string; role?: "MEMBER" | "VIEWER" }) => {
        try {
          set({ loading: true, error: null })
          await projectService.addProjectMember(projectId, payload)
          await get().fetchProjectById(projectId)
          toast.success('Đã thêm thành viên vào dự án')
          return true
        } catch (error) {
          const message = getApiErrorMessage(error, 'Lỗi thêm thành viên')
          set({ loading: false, error: message })
          toast.error(message)
          return false
        }
      },

      updateProjectDeadline: async (projectId, deadline) => {
        try {
          const result = await projectService.updateProjectDeadline(projectId, deadline)
          set((state) => ({
            projects: state.projects.map((p) =>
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

      // Backend trả về dự án đã cập nhật (kèm danh sách members), thay thẳng vào store
      removeProjectMember: async (projectId, memberId) => {
        try {
          set({ loading: true, error: null })
          const updated = await projectService.removeProjectMember(projectId, memberId)
          set((state) => ({
            projects: state.projects.map((p) => (p._id === projectId ? updated : p)),
            loading: false,
          }))
          toast.success('Đã xóa thành viên khỏi dự án')
          return true
        } catch (error) {
          console.error('Lỗi xảy ra khi removeProjectMember:', error)
          const message = getApiErrorMessage(error, 'Lỗi xóa thành viên')
          set({ loading: false, error: message })
          toast.error(message)
          return false
        }
      },
    })
)