import api from './axios'
import type { BoardCardItem, CardCommentItem } from '../types/card'

export const cardService = {
  listCards: async (workspaceId: string): Promise<BoardCardItem[]> => {
    const res = await api.get(`/workspace/${workspaceId}/board/cards`)
    return res.data.data || []
  },

  getCardDetail: async (
    workspaceId: string,
    cardId: string
  ): Promise<{ card: BoardCardItem; comments: CardCommentItem[] }> => {
    const res = await api.get(`/workspace/${workspaceId}/board/cards/${cardId}`)
    return res.data.data
  },

  createCard: async (
    workspaceId: string,
    payload: {
      columnId: string
      title: string
      description?: string
      deadline?: string | null
      estimate?: number | null
      assignees?: string[]
    }
  ): Promise<BoardCardItem> => {
    const res = await api.post(`/workspace/${workspaceId}/board/cards`, payload)
    return res.data.data
  },

  updateCard: async (
    workspaceId: string,
    cardId: string,
    payload: {
      title?: string
      description?: string
      deadline?: string | null
      estimate?: number | null
      assignees?: string[]
    }
  ): Promise<BoardCardItem> => {
    const res = await api.patch(`/workspace/${workspaceId}/board/cards/${cardId}`, payload)
    return res.data.data
  },

  moveCard: async (
    workspaceId: string,
    cardId: string,
    payload: { targetColumnId: string; targetIndex?: number; reason?: string }
  ): Promise<BoardCardItem> => {
    const res = await api.patch(`/workspace/${workspaceId}/board/cards/${cardId}/move`, payload)
    return res.data.data
  },

  deleteCard: async (workspaceId: string, cardId: string): Promise<void> => {
    await api.delete(`/workspace/${workspaceId}/board/cards/${cardId}`)
  },

  createTask: async (
    workspaceId: string,
    cardId: string,
    payload: { title: string; assigneeId?: string | null }
  ): Promise<BoardCardItem> => {
    const res = await api.post(`/workspace/${workspaceId}/board/cards/${cardId}/tasks`, payload)
    return res.data.data
  },

  updateTask: async (
    workspaceId: string,
    cardId: string,
    taskId: string,
    payload: { title?: string; isDone?: boolean; assigneeId?: string | null }
  ): Promise<BoardCardItem> => {
    const res = await api.patch(
      `/workspace/${workspaceId}/board/cards/${cardId}/tasks/${taskId}`,
      payload
    )
    return res.data.data
  },

  deleteTask: async (
    workspaceId: string,
    cardId: string,
    taskId: string
  ): Promise<BoardCardItem> => {
    const res = await api.delete(
      `/workspace/${workspaceId}/board/cards/${cardId}/tasks/${taskId}`
    )
    return res.data.data
  },

  createComment: async (
    workspaceId: string,
    cardId: string,
    content: string
  ): Promise<CardCommentItem> => {
    const res = await api.post(`/workspace/${workspaceId}/board/cards/${cardId}/comments`, {
      content,
    })
    return res.data.data
  },
}
