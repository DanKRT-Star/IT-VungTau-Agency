import { create } from 'zustand'
import { boardService } from '../services/boardService'
import { getApiErrorMessage } from '../utils/apiError'
import { useAuthStore } from './useAuthStore'
import type { WorkspaceState } from '../types/store'

// Không persist: dữ liệu phụ thuộc quyền của người đăng nhập nên luôn lấy mới từ server
export const useWorkspaceStore = create<WorkspaceState>()((set) => ({
  boards: [],
  ownerId: null,
  loading: false,
  error: null,

  reset: () => set({ boards: [], ownerId: null, loading: false, error: null }),

  fetchWorkspace: async () => {
    const ownerId = useAuthStore.getState().user?._id ?? null
    try {
      set({ loading: true, error: null })
      const boards = await boardService.fetchWorkspaceBoards()
      set({ boards, ownerId, loading: false })
    } catch (error) {
      console.error('Lỗi xảy ra khi fetchWorkspace:', error)
      set({ loading: false, error: getApiErrorMessage(error, 'Lỗi tải workspace') })
    }
  },
}))