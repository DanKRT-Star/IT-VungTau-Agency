import { create } from 'zustand'
import { toast } from 'sonner'
import { boardService } from '../services/boardService'
import { getApiErrorMessage } from '../utils/apiError'
import type { Board } from '../types/board'
import type { BoardState } from '../types/store'

// Các API ghi chỉ trả về cột; giữ lại members và project (quyền) đã tải từ GET /board
const mergeBoard = (boards: Record<string, Board>, projectId: string, board: Board) => ({
  ...boards,
  [projectId]: { ...boards[projectId], ...board },
})

export const useBoardStore = create<BoardState>()((set) => ({
  boards: {},
  loading: false,
  saving: false,
  error: null,

  reset: () => set({ boards: {}, loading: false, saving: false, error: null }),

  setProjectDeadline: (projectId, deadline) =>
    set((state) => {
      const board = state.boards[projectId]
      if (!board?.project) return state
      return {
        boards: {
          ...state.boards,
          [projectId]: { ...board, project: { ...board.project, deadline } },
        },
      }
    }),

  setProjectStatus: (projectId, status) =>
    set((state) => {
      const board = state.boards[projectId]
      if (!board?.project) return state
      return {
        boards: {
          ...state.boards,
          [projectId]: { ...board, project: { ...board.project, projectStatus: status } },
        },
      }
    }),

  fetchBoard: async (projectId) => {
    try {
      set({ loading: true, error: null })
      const board = await boardService.fetchBoard(projectId)
      set((state) => ({ boards: { ...state.boards, [projectId]: board }, loading: false }))
      return board
    } catch (error) {
      console.error('Lỗi xảy ra khi fetchBoard:', error)
      set({ loading: false, error: getApiErrorMessage(error, 'Lỗi tải bảng công việc') })
      return null
    }
  },

  createColumn: async (projectId, payload) => {
    try {
      set({ saving: true, error: null })
      const board = await boardService.createColumn(projectId, payload)
      set((state) => ({ boards: mergeBoard(state.boards, projectId, board), saving: false }))
      toast.success('Đã thêm cột')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi createColumn:', error)
      const message = getApiErrorMessage(error, 'Lỗi thêm cột')
      set({ saving: false, error: message })
      toast.error(message)
      return false
    }
  },

  updateColumn: async (projectId, columnId, payload) => {
    try {
      set({ saving: true, error: null })
      const board = await boardService.updateColumn(projectId, columnId, payload)
      set((state) => ({ boards: mergeBoard(state.boards, projectId, board), saving: false }))
      toast.success('Đã cập nhật cột')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi updateColumn:', error)
      const message = getApiErrorMessage(error, 'Lỗi cập nhật cột')
      set({ saving: false, error: message })
      toast.error(message)
      return false
    }
  },

  reorderColumns: async (projectId, columnIds) => {
    try {
      set({ saving: true, error: null })
      const board = await boardService.reorderColumns(projectId, columnIds)
      set((state) => ({ boards: mergeBoard(state.boards, projectId, board), saving: false }))
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi reorderColumns:', error)
      const message = getApiErrorMessage(error, 'Lỗi sắp xếp cột')
      set({ saving: false, error: message })
      toast.error(message)
      return false
    }
  },

  deleteColumn: async (projectId, columnId) => {
    try {
      set({ saving: true, error: null })
      const board = await boardService.deleteColumn(projectId, columnId)
      set((state) => ({ boards: mergeBoard(state.boards, projectId, board), saving: false }))
      toast.success('Đã xóa cột')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi deleteColumn:', error)
      const message = getApiErrorMessage(error, 'Lỗi xóa cột')
      set({ saving: false, error: message })
      toast.error(message)
      return false
    }
  },
}))