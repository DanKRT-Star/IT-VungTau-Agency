import api from './axios'
import type { Board } from '../types/board'
import type { WorkspaceBoard } from '../types/workspace'

// Mọi thao tác ghi đều trả về toàn bộ bảng đã cập nhật
export const boardService = {
  // Danh sách bảng của các dự án người dùng được phép thấy (trang Workspace)
  fetchWorkspaceBoards: async (): Promise<WorkspaceBoard[]> => {
    const res = await api.get('/workspace/boards')
    return res.data.data || []
  },

  fetchBoard: async (projectId: string): Promise<Board> => {
    const res = await api.get(`/projects/${projectId}/board`)
    return res.data.data
  },

  createColumn: async (
    projectId: string,
    payload: { name: string; isDone?: boolean }
  ): Promise<Board> => {
    const res = await api.post(`/projects/${projectId}/board/columns`, payload)
    return res.data.data
  },

  updateColumn: async (
    projectId: string,
    columnId: string,
    payload: { name?: string; isDone?: boolean }
  ): Promise<Board> => {
    const res = await api.patch(`/projects/${projectId}/board/columns/${columnId}`, payload)
    return res.data.data
  },

  reorderColumns: async (projectId: string, columnIds: string[]): Promise<Board> => {
    const res = await api.patch(`/projects/${projectId}/board/columns/reorder`, { columnIds })
    return res.data.data
  },

  deleteColumn: async (projectId: string, columnId: string): Promise<Board> => {
    const res = await api.delete(`/projects/${projectId}/board/columns/${columnId}`)
    return res.data.data
  },
}