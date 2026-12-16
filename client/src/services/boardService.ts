import api from './axios'
import type { Board } from '../types/board'

// Mọi thao tác ghi đều trả về toàn bộ bảng đã cập nhật
export const boardService = {
  fetchBoard: async (workspaceId: string): Promise<Board> => {
    const res = await api.get(`/workspace/${workspaceId}/board`)
    return res.data.data
  },

  createColumn: async (
    workspaceId: string,
    payload: { name: string; isDone?: boolean }
  ): Promise<Board> => {
    const res = await api.post(`/workspace/${workspaceId}/board/columns`, payload)
    return res.data.data
  },

  updateColumn: async (
    workspaceId: string,
    columnId: string,
    payload: { name?: string; isDone?: boolean }
  ): Promise<Board> => {
    const res = await api.patch(`/workspace/${workspaceId}/board/columns/${columnId}`, payload)
    return res.data.data
  },

  reorderColumns: async (workspaceId: string, columnIds: string[]): Promise<Board> => {
    const res = await api.patch(`/workspace/${workspaceId}/board/columns/reorder`, { columnIds })
    return res.data.data
  },

  deleteColumn: async (workspaceId: string, columnId: string): Promise<Board> => {
    const res = await api.delete(`/workspace/${workspaceId}/board/columns/${columnId}`)
    return res.data.data
  },
}
