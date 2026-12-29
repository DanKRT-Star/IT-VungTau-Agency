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
  cardsByWorkspace: {},
  loadingCards: false,
  activeCardId: null,
  comments: [],
  loadingDetail: false,
  submitting: false,
  error: null,

  reset: () =>
    set({
      cardsByWorkspace: {},
      loadingCards: false,
      activeCardId: null,
      comments: [],
      loadingDetail: false,
      submitting: false,
      error: null,
    }),

  fetchCards: async (workspaceId) => {
    try {
      set({ loadingCards: true, error: null })
      const cards = await cardService.listCards(workspaceId)
      set((state) => ({
        cardsByWorkspace: { ...state.cardsByWorkspace, [workspaceId]: cards },
        loadingCards: false,
      }))
    } catch (error) {
      const message = getApiErrorMessage(error, 'Lỗi tải danh sách thẻ')
      set({ loadingCards: false, error: message })
    }
  },

  openCardModal: async (workspaceId, cardId) => {
    set({ activeCardId: cardId, loadingDetail: true, comments: [] })
    try {
      const { card, comments } = await cardService.getCardDetail(workspaceId, cardId)
      // Người dùng đã đóng hoặc mở thẻ khác trong lúc chờ: bỏ kết quả cũ
      if (get().activeCardId !== cardId) return
      set((state) => ({
        cardsByWorkspace: {
          ...state.cardsByWorkspace,
          [workspaceId]: upsertCardInList(state.cardsByWorkspace[workspaceId] || [], card),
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

  createCard: async (workspaceId, payload) => {
    try {
      set({ submitting: true })
      const created = await cardService.createCard(workspaceId, payload)
      set((state) => ({
        cardsByWorkspace: {
          ...state.cardsByWorkspace,
          [workspaceId]: upsertCardInList(state.cardsByWorkspace[workspaceId] || [], created),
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

  updateCard: async (workspaceId, cardId, payload) => {
    try {
      set({ submitting: true })
      const updated = await cardService.updateCard(workspaceId, cardId, payload)
      set((state) => ({
        cardsByWorkspace: {
          ...state.cardsByWorkspace,
          [workspaceId]: upsertCardInList(state.cardsByWorkspace[workspaceId] || [], updated),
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

  moveCard: async (workspaceId, cardId, payload) => {
    try {
      set({ submitting: true })
      // Tải lại toàn bộ thẻ của bảng để giữ đồng bộ thứ tự (order) trong cột đích
      await cardService.moveCard(workspaceId, cardId, payload)
      const cards = await cardService.listCards(workspaceId)
      set((state) => ({
        cardsByWorkspace: { ...state.cardsByWorkspace, [workspaceId]: cards },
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

  deleteCard: async (workspaceId, cardId) => {
    try {
      set({ submitting: true })
      await cardService.deleteCard(workspaceId, cardId)
      set((state) => ({
        cardsByWorkspace: {
          ...state.cardsByWorkspace,
          [workspaceId]: (state.cardsByWorkspace[workspaceId] || []).filter(
            (c) => c._id !== cardId
          ),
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

  addTask: async (workspaceId, cardId, payload) => {
    try {
      set({ submitting: true })
      const updated = await cardService.createTask(workspaceId, cardId, payload)
      set((state) => ({
        cardsByWorkspace: {
          ...state.cardsByWorkspace,
          [workspaceId]: upsertCardInList(state.cardsByWorkspace[workspaceId] || [], updated),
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

  toggleTaskDone: async (workspaceId, cardId, taskId, isDone) => {
    try {
      set({ submitting: true })
      const updated = await cardService.updateTask(workspaceId, cardId, taskId, { isDone })
      set((state) => ({
        cardsByWorkspace: {
          ...state.cardsByWorkspace,
          [workspaceId]: upsertCardInList(state.cardsByWorkspace[workspaceId] || [], updated),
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

  removeTask: async (workspaceId, cardId, taskId) => {
    try {
      set({ submitting: true })
      const updated = await cardService.deleteTask(workspaceId, cardId, taskId)
      set((state) => ({
        cardsByWorkspace: {
          ...state.cardsByWorkspace,
          [workspaceId]: upsertCardInList(state.cardsByWorkspace[workspaceId] || [], updated),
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

  addComment: async (workspaceId, cardId, content) => {
    try {
      set({ submitting: true })
      const created = await cardService.createComment(workspaceId, cardId, content)
      set((state) => {
        const currentList = state.cardsByWorkspace[workspaceId] || []
        const nextList = currentList.map((c) =>
          c._id === cardId ? { ...c, commentCount: (c.commentCount ?? 0) + 1 } : c
        )
        return {
          comments: [...state.comments, created],
          cardsByWorkspace: { ...state.cardsByWorkspace, [workspaceId]: nextList },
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
