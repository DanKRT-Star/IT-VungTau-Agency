import { create } from 'zustand'
import { toast } from 'sonner'
import { cardService } from '../services/cardService'
import { getApiErrorMessage, getErrorStatus } from '../utils/apiError'
import type { BoardCardItem } from '../types/card'
import type { CardStoreState } from '../types/store'

const upsertCardInList = (list: BoardCardItem[], updated: BoardCardItem): BoardCardItem[] => {
  const exists = list.some((item) => item._id === updated._id)
  if (!exists) return [...list, updated]
  return list.map((item) => (item._id === updated._id ? updated : item))
}

const shouldRefetchCards = (error: unknown) => {
  const status = getErrorStatus(error)
  return status === 403 || status === 404 || status === 409
}

let cardGlobalResetEpoch = 0
let latestCardsLoadingRequestId = 0
const cardsRequestIds = new Map<string, number>()

export const useCardStore = create<CardStoreState>()((set, get) => ({
  cardsByWorkspace: {},
  loadingCards: false,
  activeCardId: null,
  comments: [],
  loadingDetail: false,
  submitting: false,
  error: null,

  reset: () => {
    cardGlobalResetEpoch += 1
    latestCardsLoadingRequestId += 1
    cardsRequestIds.clear()
    set({
      cardsByWorkspace: {},
      loadingCards: false,
      activeCardId: null,
      comments: [],
      loadingDetail: false,
      submitting: false,
      error: null,
    })
  },

  fetchCards: async (workspaceId) => {
    const epoch = cardGlobalResetEpoch
    const loadingReqId = ++latestCardsLoadingRequestId
    const reqId = (cardsRequestIds.get(workspaceId) ?? 0) + 1
    cardsRequestIds.set(workspaceId, reqId)
    try {
      set({ loadingCards: true, error: null })
      const cards = await cardService.listCards(workspaceId)
      if (epoch !== cardGlobalResetEpoch || cardsRequestIds.get(workspaceId) !== reqId) return
      set((state) => ({
        cardsByWorkspace: { ...state.cardsByWorkspace, [workspaceId]: cards },
        ...(loadingReqId === latestCardsLoadingRequestId ? { loadingCards: false } : {}),
      }))
    } catch (error) {
      if (epoch !== cardGlobalResetEpoch || cardsRequestIds.get(workspaceId) !== reqId) return
      const message = getApiErrorMessage(error, 'Lỗi tải danh sách thẻ')
      set({
        ...(loadingReqId === latestCardsLoadingRequestId ? { loadingCards: false } : {}),
        error: message,
      })
    }
  },

  openCardModal: async (workspaceId, cardId) => {
    const epoch = cardGlobalResetEpoch
    set({ activeCardId: cardId, loadingDetail: true, comments: [] })
    try {
      const { card, comments } = await cardService.getCardDetail(workspaceId, cardId)
      // Người dùng đã đóng, đăng xuất hoặc mở thẻ khác trong lúc chờ: bỏ kết quả cũ
      if (epoch !== cardGlobalResetEpoch || get().activeCardId !== cardId) return
      set((state) => ({
        cardsByWorkspace: {
          ...state.cardsByWorkspace,
          [workspaceId]: upsertCardInList(state.cardsByWorkspace[workspaceId] || [], card),
        },
        comments,
        loadingDetail: false,
      }))
    } catch (error) {
      if (epoch !== cardGlobalResetEpoch || get().activeCardId !== cardId) return
      const message = getApiErrorMessage(error, 'Lỗi tải chi tiết thẻ')
      toast.error(message)
      set({ loadingDetail: false, activeCardId: null })
      if (getErrorStatus(error) === 404) {
        void get().fetchCards(workspaceId)
      }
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
      if (shouldRefetchCards(error)) void get().fetchCards(workspaceId)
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
      if (shouldRefetchCards(error)) {
        void get().fetchCards(workspaceId)
        if (getErrorStatus(error) === 404 && get().activeCardId === cardId) {
          set({ activeCardId: null, comments: [] })
        }
      }
      return false
    }
  },

  moveCard: async (workspaceId, cardId, payload) => {
    try {
      set({ submitting: true })
      await cardService.moveCard(workspaceId, cardId, payload)
    } catch (error) {
      const message = getApiErrorMessage(error, 'Lỗi di chuyển thẻ')
      toast.error(message)
      set({ submitting: false })
      if (shouldRefetchCards(error)) void get().fetchCards(workspaceId)
      return false
    }

    // Tách riêng bước tải lại: nếu ghi thành công mà refetch lỗi thì không báo thất bại/rollback giả
    const epoch = cardGlobalResetEpoch
    const reqId = (cardsRequestIds.get(workspaceId) ?? 0) + 1
    cardsRequestIds.set(workspaceId, reqId)
    try {
      const cards = await cardService.listCards(workspaceId)
      if (epoch === cardGlobalResetEpoch && cardsRequestIds.get(workspaceId) === reqId) {
        set((state) => ({
          cardsByWorkspace: { ...state.cardsByWorkspace, [workspaceId]: cards },
          submitting: false,
        }))
      } else {
        set({ submitting: false })
      }
    } catch {
      set({ submitting: false })
      toast.warning('Đã di chuyển thẻ nhưng chưa tải lại được thứ tự mới nhất')
    }
    return true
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
        comments: state.activeCardId === cardId ? [] : state.comments,
        submitting: false,
      }))
      toast.success('Đã xóa thẻ')
      return true
    } catch (error) {
      const message = getApiErrorMessage(error, 'Lỗi xóa thẻ')
      toast.error(message)
      set({ submitting: false })
      if (shouldRefetchCards(error)) void get().fetchCards(workspaceId)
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
      if (shouldRefetchCards(error)) void get().fetchCards(workspaceId)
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
      if (shouldRefetchCards(error)) void get().fetchCards(workspaceId)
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
      if (shouldRefetchCards(error)) void get().fetchCards(workspaceId)
      return false
    }
  },

  addComment: async (workspaceId, cardId, content) => {
    try {
      set({ submitting: true })
      const created = await cardService.createComment(workspaceId, cardId, content)
      set((state) => {
        const isViewing = state.activeCardId === cardId
        const alreadyHas = isViewing && state.comments.some((c) => c._id === created._id)
        const currentList = state.cardsByWorkspace[workspaceId] || []
        const nextList = alreadyHas
          ? currentList
          : currentList.map((c) =>
              c._id === cardId ? { ...c, commentCount: (c.commentCount ?? 0) + 1 } : c
            )
        return {
          comments: isViewing && !alreadyHas ? [...state.comments, created] : state.comments,
          cardsByWorkspace: { ...state.cardsByWorkspace, [workspaceId]: nextList },
          submitting: false,
        }
      })
      return true
    } catch (error) {
      const message = getApiErrorMessage(error, 'Lỗi gửi bình luận')
      toast.error(message)
      set({ submitting: false })
      if (shouldRefetchCards(error)) void get().fetchCards(workspaceId)
      return false
    }
  },
}))
