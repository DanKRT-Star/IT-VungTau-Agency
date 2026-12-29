import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { connectInternalSocket } from '../services/socketClient'
import { useAuthStore } from '../stores/useAuthStore'
import { useBoardStore } from '../stores/useBoardStore'
import { useCardStore } from '../stores/useCardStore'
import { useWorkspaceStore } from '../stores/useWorkspaceStore'
import type { Board } from '../types/board'
import type { BoardCardItem, CardCommentItem } from '../types/card'

interface BaseEventPayload {
  workspaceId: string
  actorId?: string | null
  actorName?: string
  summary?: string
}

export function useWorkspaceRealtime(
  workspaceId: string | undefined,
  options: { onRemovedOrArchived?: () => void } = {}
) {
  const accessToken = useAuthStore((s) => s.accessToken)
  const currentUserId = useAuthStore((s) => s.user?._id)
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    if (!workspaceId || !accessToken) return
    const socket = connectInternalSocket()
    if (!socket) return

    const notifyOther = (payload: BaseEventPayload) => {
      if (payload.actorId && currentUserId && payload.actorId === currentUserId) return
      if (payload.actorName && payload.summary) {
        toast.info(`${payload.actorName} ${payload.summary}`, { duration: 2500 })
      }
    }

    const joinRoom = () => {
      setConnected(true)
      socket.emit('workspace:join', { workspaceId })
    }
    const handleDisconnect = () => setConnected(false)

    const handleBoardUpdated = (payload: BaseEventPayload & { board: Board; cardsRefresh?: boolean }) => {
      if (payload.workspaceId !== workspaceId) return
      useBoardStore.setState((state) => ({
        boards: {
          ...state.boards,
          [workspaceId]: { ...state.boards[workspaceId], ...payload.board },
        },
      }))
      if (payload.cardsRefresh) {
        void useCardStore.getState().fetchCards(workspaceId)
      }
      notifyOther(payload)
    }

    const handleCardUpsert = (payload: BaseEventPayload & { card: BoardCardItem }) => {
      if (payload.workspaceId !== workspaceId) return
      useCardStore.setState((state) => {
        const list = state.cardsByWorkspace[workspaceId] || []
        const exists = list.some((c) => c._id === payload.card._id)
        const nextList = exists
          ? list.map((c) => (c._id === payload.card._id ? payload.card : c))
          : [...list, payload.card]
        return {
          cardsByWorkspace: { ...state.cardsByWorkspace, [workspaceId]: nextList },
        }
      })
      notifyOther(payload)
    }

    const handleCardMoved = (payload: BaseEventPayload & { cardId: string }) => {
      if (payload.workspaceId !== workspaceId) return
      if (payload.actorId && currentUserId && payload.actorId === currentUserId) return
      void useCardStore.getState().fetchCards(workspaceId)
      notifyOther(payload)
    }

    const handleCardDeleted = (payload: BaseEventPayload & { cardId: string }) => {
      if (payload.workspaceId !== workspaceId) return
      useCardStore.setState((state) => ({
        cardsByWorkspace: {
          ...state.cardsByWorkspace,
          [workspaceId]: (state.cardsByWorkspace[workspaceId] || []).filter(
            (c) => c._id !== payload.cardId
          ),
        },
        activeCardId: state.activeCardId === payload.cardId ? null : state.activeCardId,
      }))
      notifyOther(payload)
    }

    const handleCommentAdded = (
      payload: BaseEventPayload & { cardId: string; comment: CardCommentItem }
    ) => {
      if (payload.workspaceId !== workspaceId) return
      if (payload.actorId && currentUserId && payload.actorId === currentUserId) return
      useCardStore.setState((state) => {
        const list = (state.cardsByWorkspace[workspaceId] || []).map((c) =>
          c._id === payload.cardId ? { ...c, commentCount: (c.commentCount ?? 0) + 1 } : c
        )
        const isViewing = state.activeCardId === payload.cardId
        const alreadyHas = state.comments.some((c) => c._id === payload.comment._id)
        return {
          cardsByWorkspace: { ...state.cardsByWorkspace, [workspaceId]: list },
          comments: isViewing && !alreadyHas ? [...state.comments, payload.comment] : state.comments,
        }
      })
      notifyOther(payload)
    }

    const handleWorkspaceUpdated = (payload: BaseEventPayload) => {
      if (payload.workspaceId !== workspaceId) return
      if (payload.actorId && currentUserId && payload.actorId === currentUserId) return
      void useBoardStore.getState().fetchBoard(workspaceId)
      notifyOther(payload)
    }

    const handleMembersUpdated = (payload: BaseEventPayload) => {
      if (payload.workspaceId !== workspaceId) return
      if (payload.actorId && currentUserId && payload.actorId === currentUserId) return
      void useBoardStore.getState().fetchBoard(workspaceId)
      void useWorkspaceStore.getState().fetchMembers(workspaceId)
      notifyOther(payload)
    }

    const handleEvicted = (payload: BaseEventPayload & { reason?: string }) => {
      if (payload.workspaceId !== workspaceId) return
      toast.warning(payload.reason || 'Workspace đã bị xóa hoặc bạn không còn quyền truy cập.')
      options.onRemovedOrArchived?.()
    }

    socket.on('connect', joinRoom)
    socket.on('disconnect', handleDisconnect)
    socket.on('board:updated', handleBoardUpdated)
    socket.on('card:created', handleCardUpsert)
    socket.on('card:updated', handleCardUpsert)
    socket.on('card:moved', handleCardMoved)
    socket.on('card:deleted', handleCardDeleted)
    socket.on('card:comment_added', handleCommentAdded)
    socket.on('workspace:updated', handleWorkspaceUpdated)
    socket.on('workspace:members_updated', handleMembersUpdated)
    socket.on('workspace:archived', handleEvicted)
    socket.on('workspace:access_revoked', handleEvicted)

    if (socket.connected) joinRoom()

    return () => {
      socket.emit('workspace:leave', { workspaceId })
      socket.off('connect', joinRoom)
      socket.off('disconnect', handleDisconnect)
      socket.off('board:updated', handleBoardUpdated)
      socket.off('card:created', handleCardUpsert)
      socket.off('card:updated', handleCardUpsert)
      socket.off('card:moved', handleCardMoved)
      socket.off('card:deleted', handleCardDeleted)
      socket.off('card:comment_added', handleCommentAdded)
      socket.off('workspace:updated', handleWorkspaceUpdated)
      socket.off('workspace:members_updated', handleMembersUpdated)
      socket.off('workspace:archived', handleEvicted)
      socket.off('workspace:access_revoked', handleEvicted)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, accessToken, currentUserId])

  return { connected }
}
