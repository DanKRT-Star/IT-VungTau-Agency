import { create } from 'zustand'
import { toast } from 'sonner'
import { cardService } from '../services/cardService'
import { getApiErrorMessage } from '../utils/apiError'
import type { BoardCardItem } from '../types/card'
import type { CardStoreState } from '../types/store'

const upsertCardInList = (list: BoardCardItem[], updated: BoardCardItem): BoardCardItem[] => {
  const exists = list.some((item) => item._id === updated._id)
  if (!exists) return [...list, updated]
  return list.map((item) => (item._id === updated._id ? updated : item))
}

export const useCardStore = create<CardStoreState>()((set, get) => ({
  cardsByProject: {},
  loadingCards: false,
  activeCardId: null,
  comments: [],
  loadingDetail: false,
  submitting: false,
  error: null,

  reset: () =>
    set({
      cardsByProject: {},
      loadingCards: false,
      activeCardId: null,
      comments: [],
      loadingDetail: false,
      submitting: false,
      error: null,
    }),

  fetchCards: async (projectId) => {
    try {
      set({ loadingCards: true, error: null })
      const cards = await cardService.listCards(projectId)
      set((state) => ({
        cardsByProject: { ...state.cardsByProject, [projectId]: cards },
        loadingCards: false,
      }))
    } catch (error) {
      const message = getApiErrorMessage(error, 'Lỗi tải danh sách thẻ')
      set({ loadingCards: false, error: message })
    }
  },

  openCardModal: async (projectId, cardId) => {
    set({ activeCardId: cardId, loadingDetail: true, comments: [] })
    try {
      const { card, comments } = await cardService.getCardDetail(projectId, cardId)
      // Người dùng đã đóng hoặc mở thẻ khác trong lúc chờ: bỏ kết quả cũ
      if (get().activeCardId !== cardId) return
      set((state) => ({
        cardsByProject: {
          ...state.cardsByProject,
          [projectId]: upsertCardInList(state.cardsByProject[projectId] || [], card),
        },
        comments,
        loadingDetail: false,
      }))
    } catch (error) {
      if (get().activeCardId !== cardId) return
      const message = getApiErrorMessage(error, 'Lỗi tải chi tiết thẻ')
      toast.error(message)
      set({ loadingDetail: false, activeCardId: null })
    }
  },

  closeCardModal: () => set({ activeCardId: null, comments: [], loadingDetail: false }),

  createCard: async (projectId, payload) => {
    try {
      set({ submitting: true })
      const created = await cardService.createCard(projectId, payload)
      set((state) => ({
        cardsByProject: {
          ...state.cardsByProject,
          [projectId]: upsertCardInList(state.cardsByProject[projectId] || [], created),
        },
        submitting: false,
      }))
      toast.success('Đã tạo thẻ mới')
      return true
    } catch (error) {
      const message = getApiErrorMessage(error, 'Lỗi tạo thẻ')
      toast.error(message)
      set({ submitting: false })
      return false
    }
  },

  updateCard: async (projectId, cardId, payload) => {
    try {
      set({ submitting: true })
      const updated = await cardService.updateCard(projectId, cardId, payload)
      set((state) => ({
        cardsByProject: {
          ...state.cardsByProject,
          [projectId]: upsertCardInList(state.cardsByProject[projectId] || [], updated),
        },
        submitting: false,
      }))
      toast.success('Đã cập nhật thẻ')
      return true
    } catch (error) {
      const message = getApiErrorMessage(error, 'Lỗi cập nhật thẻ')
      toast.error(message)
      set({ submitting: false })
      return false
    }
  },

  moveCard: async (projectId, cardId, payload) => {
    try {
      set({ submitting: true })
      // Tải lại toàn bộ thẻ của bảng để giữ đồng bộ thứ tự (order) trong cột đích
      await cardService.moveCard(projectId, cardId, payload)
      const cards = await cardService.listCards(projectId)
      set((state) => ({
        cardsByProject: { ...state.cardsByProject, [projectId]: cards },
        submitting: false,
      }))
      return true
    } catch (error) {
      const message = getApiErrorMessage(error, 'Lỗi di chuyển thẻ')
      toast.error(message)
      set({ submitting: false })
      return false
    }
  },

  deleteCard: async (projectId, cardId) => {
    try {
      set({ submitting: true })
      await cardService.deleteCard(projectId, cardId)
      set((state) => ({
        cardsByProject: {
          ...state.cardsByProject,
          [projectId]: (state.cardsByProject[projectId] || []).filter((c) => c._id !== cardId),
        },
        activeCardId: state.activeCardId === cardId ? null : state.activeCardId,
        submitting: false,
      }))
      toast.success('Đã xóa thẻ')
      return true
    } catch (error) {
      const message = getApiErrorMessage(error, 'Lỗi xóa thẻ')
      toast.error(message)
      set({ submitting: false })
      return false
    }
  },

  addTask: async (projectId, cardId, payload) => {
    try {
      set({ submitting: true })
      const updated = await cardService.createTask(projectId, cardId, payload)
      set((state) => ({
        cardsByProject: {
          ...state.cardsByProject,
          [projectId]: upsertCardInList(state.cardsByProject[projectId] || [], updated),
        },
        submitting: false,
      }))
      return true
    } catch (error) {
      const message = getApiErrorMessage(error, 'Lỗi thêm task')
      toast.error(message)
      set({ submitting: false })
      return false
    }
  },

  toggleTaskDone: async (projectId, cardId, taskId, isDone) => {
    try {
      set({ submitting: true })
      const updated = await cardService.updateTask(projectId, cardId, taskId, { isDone })
      set((state) => ({
        cardsByProject: {
          ...state.cardsByProject,
          [projectId]: upsertCardInList(state.cardsByProject[projectId] || [], updated),
        },
        submitting: false,
      }))
      return true
    } catch (error) {
      const message = getApiErrorMessage(error, 'Lỗi cập nhật task')
      toast.error(message)
      set({ submitting: false })
      return false
    }
  },

  removeTask: async (projectId, cardId, taskId) => {
    try {
      set({ submitting: true })
      const updated = await cardService.deleteTask(projectId, cardId, taskId)
      set((state) => ({
        cardsByProject: {
          ...state.cardsByProject,
          [projectId]: upsertCardInList(state.cardsByProject[projectId] || [], updated),
        },
        submitting: false,
      }))
      return true
    } catch (error) {
      const message = getApiErrorMessage(error, 'Lỗi xóa task')
      toast.error(message)
      set({ submitting: false })
      return false
    }
  },

  addComment: async (projectId, cardId, content) => {
    try {
      set({ submitting: true })
      const created = await cardService.createComment(projectId, cardId, content)
      set((state) => {
        const currentList = state.cardsByProject[projectId] || []
        const nextList = currentList.map((c) =>
          c._id === cardId ? { ...c, commentCount: (c.commentCount ?? 0) + 1 } : c
        )
        return {
          comments: [...state.comments, created],
          cardsByProject: { ...state.cardsByProject, [projectId]: nextList },
          submitting: false,
        }
      })
      return true
    } catch (error) {
      const message = getApiErrorMessage(error, 'Lỗi gửi bình luận')
      toast.error(message)
      set({ submitting: false })
      return false
    }
  },
}))