import api from './axios'
import type { BoardCardItem, CardCommentItem } from '../types/card'

export const cardService = {
  listCards: async (projectId: string): Promise<BoardCardItem[]> => {
    const res = await api.get(`/projects/${projectId}/board/cards`)
    return res.data.data || []
  },

  getCardDetail: async (
    projectId: string,
    cardId: string
  ): Promise<{ card: BoardCardItem; comments: CardCommentItem[] }> => {
    const res = await api.get(`/projects/${projectId}/board/cards/${cardId}`)
    return res.data.data
  },

  createCard: async (
    projectId: string,
    payload: {
      columnId: string
      title: string
      description?: string
      deadline?: string | null
      estimate?: number | null
      assignees?: string[]
    }
  ): Promise<BoardCardItem> => {
    const res = await api.post(`/projects/${projectId}/board/cards`, payload)
    return res.data.data
  },

  updateCard: async (
    projectId: string,
    cardId: string,
    payload: {
      title?: string
      description?: string
      deadline?: string | null
      estimate?: number | null
      assignees?: string[]
    }
  ): Promise<BoardCardItem> => {
    const res = await api.patch(`/projects/${projectId}/board/cards/${cardId}`, payload)
    return res.data.data
  },

  moveCard: async (
    projectId: string,
    cardId: string,
    payload: { targetColumnId: string; targetIndex?: number }
  ): Promise<BoardCardItem> => {
    const res = await api.patch(`/projects/${projectId}/board/cards/${cardId}/move`, payload)
    return res.data.data
  },

  deleteCard: async (projectId: string, cardId: string): Promise<void> => {
    await api.delete(`/projects/${projectId}/board/cards/${cardId}`)
  },

  createTask: async (
    projectId: string,
    cardId: string,
    payload: { title: string; assigneeId?: string | null }
  ): Promise<BoardCardItem> => {
    const res = await api.post(`/projects/${projectId}/board/cards/${cardId}/tasks`, payload)
    return res.data.data
  },

  updateTask: async (
    projectId: string,
    cardId: string,
    taskId: string,
    payload: { title?: string; isDone?: boolean; assigneeId?: string | null }
  ): Promise<BoardCardItem> => {
    const res = await api.patch(
      `/projects/${projectId}/board/cards/${cardId}/tasks/${taskId}`,
      payload
    )
    return res.data.data
  },

  deleteTask: async (projectId: string, cardId: string, taskId: string): Promise<BoardCardItem> => {
    const res = await api.delete(`/projects/${projectId}/board/cards/${cardId}/tasks/${taskId}`)
    return res.data.data
  },

  createComment: async (
    projectId: string,
    cardId: string,
    content: string
  ): Promise<CardCommentItem> => {
    const res = await api.post(`/projects/${projectId}/board/cards/${cardId}/comments`, {
      content,
    })
    return res.data.data
  },
}