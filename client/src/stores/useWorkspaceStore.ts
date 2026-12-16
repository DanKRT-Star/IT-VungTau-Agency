import { create } from 'zustand'
import { toast } from 'sonner'
import { workspaceService } from '../services/workspaceService'
import { getApiErrorMessage } from '../utils/apiError'
import { useAuthStore } from './useAuthStore'
import { useBoardStore } from './useBoardStore'
import type { WorkspaceState } from '../types/store'
import type { WorkspaceMeta } from '../types/workspace'

const syncMetaToBoard = (workspaceId: string, meta: WorkspaceMeta) => {
  useBoardStore.getState().setWorkspaceMeta(workspaceId, meta)
}

// Không persist: dữ liệu phụ thuộc quyền của người đăng nhập nên luôn lấy mới từ server
export const useWorkspaceStore = create<WorkspaceState>()((set, get) => ({
  boards: [],
  membersByWorkspace: {},
  ownerId: null,
  loading: false,
  saving: false,
  loadingMembers: false,
  error: null,

  reset: () =>
    set({
      boards: [],
      membersByWorkspace: {},
      ownerId: null,
      loading: false,
      saving: false,
      loadingMembers: false,
      error: null,
    }),

  fetchWorkspace: async (projectId) => {
    const ownerId = useAuthStore.getState().user?._id ?? null
    try {
      set({ loading: true, error: null })
      const boards = await workspaceService.fetchWorkspaces(projectId)
      set({ boards, ownerId, loading: false })
    } catch (error) {
      console.error('Lỗi xảy ra khi fetchWorkspace:', error)
      set({ loading: false, error: getApiErrorMessage(error, 'Lỗi tải workspace') })
    }
  },

  createWorkspace: async (payload) => {
    try {
      set({ saving: true, error: null })
      const created = await workspaceService.createWorkspace(payload)
      set({ saving: false })
      await get().fetchWorkspace()
      toast.success('Đã tạo workspace mới')
      return created
    } catch (error) {
      console.error('Lỗi xảy ra khi createWorkspace:', error)
      const message = getApiErrorMessage(error, 'Lỗi tạo workspace')
      set({ saving: false, error: message })
      toast.error(message)
      return null
    }
  },

  updateWorkspace: async (workspaceId, payload) => {
    try {
      set({ saving: true, error: null })
      const updated = await workspaceService.updateWorkspace(workspaceId, payload)
      set((state) => ({
        boards: state.boards.map((b) =>
          b._id === workspaceId
            ? {
                ...b,
                name: updated.name,
                description: updated.description,
                project: updated.project,
                lead: updated.lead,
                memberCount: updated.memberCount,
                myRole: updated.myRole,
                canManage: updated.canManage,
              }
            : b
        ),
        saving: false,
      }))
      syncMetaToBoard(workspaceId, updated)
      toast.success('Đã cập nhật workspace')
      return updated
    } catch (error) {
      console.error('Lỗi xảy ra khi updateWorkspace:', error)
      const message = getApiErrorMessage(error, 'Lỗi cập nhật workspace')
      set({ saving: false, error: message })
      toast.error(message)
      return null
    }
  },

  archiveWorkspace: async (workspaceId) => {
    try {
      set({ saving: true, error: null })
      await workspaceService.archiveWorkspace(workspaceId)
      set((state) => ({
        boards: state.boards.filter((b) => b._id !== workspaceId),
        saving: false,
      }))
      toast.success('Đã lưu trữ workspace')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi archiveWorkspace:', error)
      const message = getApiErrorMessage(error, 'Lỗi lưu trữ workspace')
      set({ saving: false, error: message })
      toast.error(message)
      return false
    }
  },

  linkProject: async (workspaceId, projectId) => {
    try {
      set({ saving: true, error: null })
      const updated = await workspaceService.linkProject(workspaceId, projectId)
      set((state) => ({
        boards: state.boards.map((b) =>
          b._id === workspaceId ? { ...b, project: updated.project } : b
        ),
        saving: false,
      }))
      syncMetaToBoard(workspaceId, updated)
      toast.success('Đã liên kết dự án vào workspace')
      return updated
    } catch (error) {
      console.error('Lỗi xảy ra khi linkProject:', error)
      const message = getApiErrorMessage(error, 'Lỗi liên kết dự án')
      set({ saving: false, error: message })
      toast.error(message)
      return null
    }
  },

  unlinkProject: async (workspaceId) => {
    try {
      set({ saving: true, error: null })
      const updated = await workspaceService.unlinkProject(workspaceId)
      set((state) => ({
        boards: state.boards.map((b) =>
          b._id === workspaceId ? { ...b, project: null } : b
        ),
        saving: false,
      }))
      syncMetaToBoard(workspaceId, updated)
      toast.success('Đã gỡ liên kết dự án khỏi workspace')
      return updated
    } catch (error) {
      console.error('Lỗi xảy ra khi unlinkProject:', error)
      const message = getApiErrorMessage(error, 'Lỗi gỡ liên kết dự án')
      set({ saving: false, error: message })
      toast.error(message)
      return null
    }
  },

  fetchMembers: async (workspaceId) => {
    try {
      set({ loadingMembers: true, error: null })
      const members = await workspaceService.listMembers(workspaceId)
      set((state) => ({
        membersByWorkspace: { ...state.membersByWorkspace, [workspaceId]: members },
        loadingMembers: false,
      }))
      return members
    } catch (error) {
      console.error('Lỗi xảy ra khi fetchMembers:', error)
      set({ loadingMembers: false, error: getApiErrorMessage(error, 'Lỗi tải thành viên') })
      return []
    }
  },

  addMember: async (workspaceId, payload) => {
    try {
      set({ saving: true, error: null })
      const members = await workspaceService.addMember(workspaceId, payload)
      set((state) => ({
        membersByWorkspace: { ...state.membersByWorkspace, [workspaceId]: members },
        saving: false,
      }))
      toast.success('Đã thêm thành viên vào workspace')
      return true
    } catch (error) {
      const message = getApiErrorMessage(error, 'Lỗi thêm thành viên')
      set({ saving: false, error: message })
      toast.error(message)
      return false
    }
  },

  updateMemberRole: async (workspaceId, memberId, role) => {
    try {
      set({ saving: true, error: null })
      const members = await workspaceService.updateMemberRole(workspaceId, memberId, role)
      set((state) => ({
        membersByWorkspace: { ...state.membersByWorkspace, [workspaceId]: members },
        saving: false,
      }))
      toast.success('Đã cập nhật vai trò thành viên')
      return true
    } catch (error) {
      const message = getApiErrorMessage(error, 'Lỗi cập nhật vai trò')
      set({ saving: false, error: message })
      toast.error(message)
      return false
    }
  },

  removeMember: async (workspaceId, memberId) => {
    try {
      set({ saving: true, error: null })
      const members = await workspaceService.removeMember(workspaceId, memberId)
      set((state) => ({
        membersByWorkspace: { ...state.membersByWorkspace, [workspaceId]: members },
        saving: false,
      }))
      toast.success('Đã xóa thành viên khỏi workspace')
      return true
    } catch (error) {
      const message = getApiErrorMessage(error, 'Lỗi xóa thành viên')
      set({ saving: false, error: message })
      toast.error(message)
      return false
    }
  },
}))
