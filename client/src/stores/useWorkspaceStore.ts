import { create } from 'zustand'
import { toast } from 'sonner'
import { workspaceService } from '../services/workspaceService'
import { createInitialPagination, WORKSPACE_PAGE_SIZE } from '../types/pagination'
import { getApiErrorMessage } from '../utils/apiError'
import { notifyBulkDeleteResult } from '../utils/bulkDelete'
import { useAuthStore } from './useAuthStore'
import { useBoardStore } from './useBoardStore'
import type { WorkspaceState } from '../types/store'
import type { WorkspaceBoard, WorkspaceMeta } from '../types/workspace'

const syncMetaToBoard = (workspaceId: string, meta: WorkspaceMeta) => {
  useBoardStore.getState().setWorkspaceMeta(workspaceId, meta)
}

let latestWorkspacePageRequestId = 0

// Không persist: dữ liệu phụ thuộc quyền của người đăng nhập nên luôn lấy mới từ server
export const useWorkspaceStore = create<WorkspaceState>()((set, get) => ({
  boards: [],
  paginatedBoards: [],
  pagination: createInitialPagination(WORKSPACE_PAGE_SIZE),
  lastPageParams: null,
  membersByWorkspace: {},
  ownerId: null,
  loading: false,
  listLoading: false,
  saving: false,
  loadingMembers: false,
  error: null,

  reset: () => {
    latestWorkspacePageRequestId++
    set({
      boards: [],
      paginatedBoards: [],
      pagination: createInitialPagination(WORKSPACE_PAGE_SIZE),
      lastPageParams: null,
      membersByWorkspace: {},
      ownerId: null,
      loading: false,
      listLoading: false,
      saving: false,
      loadingMembers: false,
      error: null,
    })
  },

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

  fetchWorkspacePage: async (params = {}) => {
    const ownerId = useAuthStore.getState().user?._id ?? null
    const requestId = ++latestWorkspacePageRequestId
    try {
      set({ listLoading: true, error: null, lastPageParams: params })
      const { data: paginatedBoards, pagination } =
        await workspaceService.fetchWorkspacesPage(params)
      if (requestId !== latestWorkspacePageRequestId) return
      set({ paginatedBoards, pagination, ownerId, listLoading: false })
    } catch (error) {
      if (requestId !== latestWorkspacePageRequestId) return
      console.error('Lỗi xảy ra khi fetchWorkspacePage:', error)
      set({ listLoading: false, error: getApiErrorMessage(error, 'Lỗi tải workspace') })
    }
  },

  createWorkspace: async (payload) => {
    try {
      set({ saving: true, error: null })
      const created = await workspaceService.createWorkspace(payload)
      set({ saving: false })
      const lastParams = get().lastPageParams
      await Promise.all([
        get().boards.length > 0 ? get().fetchWorkspace() : null,
        lastParams ? get().fetchWorkspacePage({ ...lastParams, page: 1 }) : null,
      ])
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
      const patchBoard = (b: WorkspaceBoard): WorkspaceBoard =>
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
      set((state) => ({
        boards: state.boards.map(patchBoard),
        paginatedBoards: state.paginatedBoards.map(patchBoard),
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
      const { lastPageParams, paginatedBoards, pagination } = get()
      set((state) => ({
        boards: state.boards.filter((b) => b._id !== workspaceId),
        paginatedBoards: state.paginatedBoards.filter((b) => b._id !== workspaceId),
        saving: false,
      }))
      if (lastPageParams) {
        const currentPage = lastPageParams.page ?? pagination.page
        const nextPage =
          paginatedBoards.length <= 1 && currentPage > 1 ? currentPage - 1 : currentPage
        await get().fetchWorkspacePage({ ...lastPageParams, page: nextPage })
      }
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

  bulkArchiveWorkspaces: async (ids) => {
    try {
      set({ saving: true, error: null })
      const result = await workspaceService.bulkArchiveWorkspaces(ids)
      const deletedSet = new Set(result.deletedIds)
      const { lastPageParams, paginatedBoards, pagination } = get()
      const remainingOnPage = paginatedBoards.filter((b) => !deletedSet.has(b._id)).length
      set((state) => ({
        boards: state.boards.filter((b) => !deletedSet.has(b._id)),
        paginatedBoards: state.paginatedBoards.filter((b) => !deletedSet.has(b._id)),
        saving: false,
      }))
      if (lastPageParams) {
        const currentPage = lastPageParams.page ?? pagination.page
        const nextPage = remainingOnPage === 0 && currentPage > 1 ? currentPage - 1 : currentPage
        await get().fetchWorkspacePage({ ...lastPageParams, page: nextPage })
      }
      notifyBulkDeleteResult(result, `Đã lưu trữ ${result.deletedCount} workspace`)
      return result
    } catch (error) {
      console.error('Lỗi xảy ra khi bulkArchiveWorkspaces:', error)
      const message = getApiErrorMessage(error, 'Lỗi lưu trữ hàng loạt workspace')
      set({ saving: false, error: message })
      toast.error(message)
      return null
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
        paginatedBoards: state.paginatedBoards.map((b) =>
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
        paginatedBoards: state.paginatedBoards.map((b) =>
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

  addMembersBulk: async (workspaceId, members) => {
    try {
      set({ saving: true, error: null })
      const result = await workspaceService.addMembersBulk(workspaceId, members)
      set((state) => ({
        membersByWorkspace: { ...state.membersByWorkspace, [workspaceId]: result.members },
        saving: false,
      }))
      if (result.addedCount > 0) toast.success(`Đã thêm ${result.addedCount} thành viên`)
      if (result.skipped.length > 0) {
        toast.warning(`Bỏ qua ${result.skipped.length} người`, {
          description: result.skipped.map((s) => s.reason).join('; '),
        })
      }
      return result
    } catch (error) {
      const message = getApiErrorMessage(error, 'Lỗi thêm thành viên')
      set({ saving: false, error: message })
      toast.error(message)
      return null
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
