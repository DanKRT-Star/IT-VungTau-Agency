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
  const accessToken = useAuthStore((s) => s.accessToken)

  const [conversations, setConversations] = useState<StaffConversationItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [connected, setConnected] = useState(false)

  const latest = useRef({ activeConversationId, onRevoked })
  useEffect(() => {
    latest.current = { activeConversationId, onRevoked }
  }, [activeConversationId, onRevoked])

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
    if (!accessToken) return
    const socket = connectInternalSocket()
    if (!socket) return

    const onConnect = () => setConnected(true)
    const onDisconnect = () => setConnected(false)

    const onUpdated = (p: UpdatedPayload) => {
      const isViewing = p.conversationId === latest.current.activeConversationId
      const isFromSelf = p.senderType === 'user' && String(p.senderId) === String(userId)

      setConversations((prev) =>
        prev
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
      )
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
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('chat:updated', onUpdated)
      socket.off('chat:access_revoked', onAccessRevoked)
    }
  }, [accessToken, userId])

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
