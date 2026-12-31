import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { chatService } from '../services/chatService'
import { connectInternalSocket } from '../services/socketClient'
import { useAuthStore } from '../stores/useAuthStore'
import type { StaffConversationItem } from '../types/chat'
import { getApiErrorMessage } from '../utils/apiError'

type UpdatedPayload = {
  conversationId: string
  customerId: string
  lastMessageText: string
  lastMessageAt: string
  lastMessageSenderName: string
  lastMessageSenderType: 'customer' | 'user'
  senderType: 'customer' | 'user'
  senderId: string
}

const toTime = (iso?: string | null) => (iso ? new Date(iso).getTime() : 0)

export function useConversationList({
  activeConversationId,
  onRevoked,
}: {
  activeConversationId: string | null
  onRevoked: (conversationId: string) => void
}) {
  const userId = useAuthStore((s) => s.user?._id)
  const isAuthenticated = useAuthStore((s) => Boolean(s.accessToken))

  const [conversations, setConversations] = useState<StaffConversationItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [connected, setConnected] = useState(false)

  const latest = useRef({ activeConversationId, onRevoked, search })
  useEffect(() => {
    latest.current = { activeConversationId, onRevoked, search }
  }, [activeConversationId, onRevoked, search])

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoading(true)
      setError(null)
      try {
        const items = await chatService.listConversations(search || undefined)
        if (active) setConversations(items)
      } catch (err) {
        if (active) setError(getApiErrorMessage(err, 'Không tải được danh sách hội thoại'))
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [search])

  useEffect(() => {
    if (!isAuthenticated) return
    const socket = connectInternalSocket()
    if (!socket) return

    let active = true
    let hasConnectedOnce = false
    let refreshInFlight = false

    const resyncConversations = async () => {
      if (refreshInFlight) return
      refreshInFlight = true
      try {
        const items = await chatService.listConversations(latest.current.search || undefined)
        if (active) setConversations(items)
      } catch {
        // Bỏ qua lỗi đồng bộ nền tạm thời
      } finally {
        refreshInFlight = false
      }
    }

    const onConnect = () => {
      setConnected(true)
      if (hasConnectedOnce) {
        void resyncConversations()
      }
      hasConnectedOnce = true
    }
    const onDisconnect = () => setConnected(false)

    const onUpdated = (p: UpdatedPayload) => {
      const isViewing = p.conversationId === latest.current.activeConversationId
      const isFromSelf = p.senderType === 'user' && String(p.senderId) === String(userId)

      let found = false
      setConversations((prev) => {
        if (!prev.some((item) => item.customer._id === p.customerId)) {
          return prev
        }
        found = true
        return prev
          .map((item) =>
            item.customer._id !== p.customerId
              ? item
              : {
                  ...item,
                  _id: p.conversationId,
                  lastMessageText: p.lastMessageText,
                  lastMessageAt: p.lastMessageAt,
                  lastMessageSenderName: p.lastMessageSenderName,
                  lastMessageSenderType: p.lastMessageSenderType,
                  unreadCount: isViewing || isFromSelf ? 0 : item.unreadCount + 1,
                }
          )
          .sort(
            (a, b) =>
              toTime(b.lastMessageAt) - toTime(a.lastMessageAt) ||
              a.customer.fullName.localeCompare(b.customer.fullName, 'vi')
          )
      })
      if (!found) {
        void resyncConversations()
      }
    }

    const onAccessRevoked = (p: { conversationId: string; reason?: string }) => {
      toast.warning(p.reason || 'Bạn không còn phụ trách khách hàng này.')
      setConversations((prev) => prev.filter((c) => c._id !== p.conversationId))
      latest.current.onRevoked(p.conversationId)
    }

    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('chat:updated', onUpdated)
    socket.on('chat:access_revoked', onAccessRevoked)
    if (socket.connected) onConnect()

    return () => {
      active = false
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('chat:updated', onUpdated)
      socket.off('chat:access_revoked', onAccessRevoked)
    }
  }, [isAuthenticated, userId])

  const upsert = useCallback((conv: StaffConversationItem) => {
    const next = { ...conv, unreadCount: 0 }
    setConversations((prev) =>
      prev.some((c) => c.customer._id === conv.customer._id)
        ? prev.map((c) => (c.customer._id === conv.customer._id ? next : c))
        : [next, ...prev]
    )
  }, [])

  const clearUnread = useCallback((conversationId: string) => {
    setConversations((prev) =>
      prev.map((c) => (c._id === conversationId ? { ...c, unreadCount: 0 } : c))
    )
  }, [])

  return { conversations, loading, error, connected, setSearch, upsert, clearUnread }
}
