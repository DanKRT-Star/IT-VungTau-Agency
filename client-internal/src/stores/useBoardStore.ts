import { create } from 'zustand'
import { toast } from 'sonner'
import { boardService } from '../services/boardService'
import { getApiErrorMessage, getErrorStatus } from '../utils/apiError'
import type { Board } from '../types/board'
import type { BoardState } from '../types/store'

// Các API ghi chỉ trả về cột; giữ lại members và workspace (quyền) đã tải từ GET /board
const mergeBoard = (boards: Record<string, Board>, workspaceId: string, board: Board) => ({
  ...boards,
  [workspaceId]: { ...boards[workspaceId], ...board },
})

const shouldRefetchBoard = (error: unknown) => {
  const status = getErrorStatus(error)
  return status === 403 || status === 404 || status === 409
}

let boardGlobalResetEpoch = 0
let latestBoardLoadingRequestId = 0
const boardRequestIds = new Map<string, number>()

export const useBoardStore = create<BoardState>()((set, get) => ({
  boards: {},
  loading: false,
  saving: false,
  error: null,

  reset: () => {
    boardGlobalResetEpoch += 1
    latestBoardLoadingRequestId += 1
    boardRequestIds.clear()
    set({ boards: {}, loading: false, saving: false, error: null })
  },

  setWorkspaceMeta: (workspaceId, meta) =>
    set((state) => {
      const board = state.boards[workspaceId]
      if (!board) return state
      const { members, ...workspaceFields } = meta
      return {
        boards: {
          ...state.boards,
          [workspaceId]: {
            ...board,
            workspace: { ...board.workspace, ...workspaceFields },
            ...(members ? { members } : {}),
          },
        },
      }
    }),

  setProjectDeadline: (projectId, deadline) =>
    set((state) => {
      const nextBoards = { ...state.boards }
      let changed = false
      for (const [workspaceId, board] of Object.entries(state.boards)) {
        if (board.workspace?.project?._id === projectId) {
          changed = true
          nextBoards[workspaceId] = {
            ...board,
            workspace: {
              ...board.workspace,
              project: { ...board.workspace.project, deadline },
            },
          }
        }
      }
      return changed ? { boards: nextBoards } : state
    }),

  setProjectStatus: (projectId, status) =>
    set((state) => {
      const nextBoards = { ...state.boards }
      let changed = false
      for (const [workspaceId, board] of Object.entries(state.boards)) {
        if (board.workspace?.project?._id === projectId) {
          changed = true
          nextBoards[workspaceId] = {
            ...board,
            workspace: {
              ...board.workspace,
              project: { ...board.workspace.project, status },
            },
          }
        }
      }
      return changed ? { boards: nextBoards } : state
    }),

  fetchBoard: async (workspaceId) => {
    const epoch = boardGlobalResetEpoch
    const loadingReqId = ++latestBoardLoadingRequestId
    const reqId = (boardRequestIds.get(workspaceId) ?? 0) + 1
    boardRequestIds.set(workspaceId, reqId)
    try {
      set({ loading: true, error: null })
      const board = await boardService.fetchBoard(workspaceId)
      if (epoch !== boardGlobalResetEpoch || boardRequestIds.get(workspaceId) !== reqId) {
        return null
      }
      set((state) => ({
        boards: { ...state.boards, [workspaceId]: board },
        ...(loadingReqId === latestBoardLoadingRequestId ? { loading: false } : {}),
      }))
      return board
    } catch (error) {
      if (epoch !== boardGlobalResetEpoch || boardRequestIds.get(workspaceId) !== reqId) {
        return null
      }
      console.error('Lỗi xảy ra khi fetchBoard:', error)
      set({
        ...(loadingReqId === latestBoardLoadingRequestId ? { loading: false } : {}),
        error: getApiErrorMessage(error, 'Lỗi tải bảng công việc'),
      })
      return null
    }
  },

  createColumn: async (workspaceId, payload) => {
    try {
      set({ saving: true, error: null })
      const board = await boardService.createColumn(workspaceId, payload)
      set((state) => ({ boards: mergeBoard(state.boards, workspaceId, board), saving: false }))
      toast.success('Đã thêm cột')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi createColumn:', error)
      const message = getApiErrorMessage(error, 'Lỗi thêm cột')
      set({ saving: false, error: message })
      toast.error(message)
      if (shouldRefetchBoard(error)) void get().fetchBoard(workspaceId)
      return false
    }
  },

  updateColumn: async (workspaceId, columnId, payload) => {
    try {
      set({ saving: true, error: null })
      const board = await boardService.updateColumn(workspaceId, columnId, payload)
      set((state) => ({ boards: mergeBoard(state.boards, workspaceId, board), saving: false }))
      toast.success('Đã cập nhật cột')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi updateColumn:', error)
      const message = getApiErrorMessage(error, 'Lỗi cập nhật cột')
      set({ saving: false, error: message })
      toast.error(message)
      if (shouldRefetchBoard(error)) void get().fetchBoard(workspaceId)
      return false
    }
  },

  reorderColumns: async (workspaceId, columnIds) => {
    try {
      set({ saving: true, error: null })
      const board = await boardService.reorderColumns(workspaceId, columnIds)
      set((state) => ({ boards: mergeBoard(state.boards, workspaceId, board), saving: false }))
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi reorderColumns:', error)
      const message = getApiErrorMessage(error, 'Lỗi sắp xếp cột')
      set({ saving: false, error: message })
      toast.error(message)
      if (shouldRefetchBoard(error)) void get().fetchBoard(workspaceId)
      return false
    }
  },

  deleteColumn: async (workspaceId, columnId) => {
    try {
      set({ saving: true, error: null })
      const board = await boardService.deleteColumn(workspaceId, columnId)
      set((state) => ({ boards: mergeBoard(state.boards, workspaceId, board), saving: false }))
      toast.success('Đã xóa cột')
      return true
    } catch (error) {
      console.error('Lỗi xảy ra khi deleteColumn:', error)
      const message = getApiErrorMessage(error, 'Lỗi xóa cột')
      set({ saving: false, error: message })
      toast.error(message)
      if (shouldRefetchBoard(error)) void get().fetchBoard(workspaceId)
      return false
    }
  },
}))
