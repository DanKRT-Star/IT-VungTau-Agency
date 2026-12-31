import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { chatService } from '../services/chatService'
import { connectInternalSocket } from '../services/socketClient'
import { useAuthStore } from '../stores/useAuthStore'
import type { ChatMessage } from '../types/chat'
import { getApiErrorMessage } from '../utils/apiError'

type ReadPayload = {
  conversationId: string
  principalType: 'customer' | 'user'
  principalId: string
  readAt: string
}

/** Dùng trong component có key={conversationId}, nên state tự reset khi đổi hội thoại. */
export function useChatMessages(conversationId: string, onRead: (id: string) => void) {
  const userId = useAuthStore((s) => s.user?._id)
  const isAuthenticated = useAuthStore((s) => Boolean(s.accessToken))

  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [sending, setSending] = useState(false)
  const inFlightRef = useRef(false)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const bottomRef = useRef<HTMLDivElement | null>(null)

  const isNearBottom = () => {
    const el = scrollContainerRef.current
    if (!el) return true
    return el.scrollHeight - el.scrollTop - el.clientHeight < 120
  }

  const scrollToBottom = () =>
    requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }))

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const page = await chatService.fetchMessages(conversationId, { limit: 30 })
        if (!active) return
        setMessages((prev) => {
          // Giữ lại tin realtime đến trong lúc đang tải
          const seen = new Set(page.messages.map((m) => m._id))
          return [...page.messages, ...prev.filter((m) => !seen.has(m._id))]
        })
        setHasMore(page.hasMore)
        setNextCursor(page.nextCursor)
        onRead(conversationId)
        void chatService.markRead(conversationId).catch(() => {})
      } catch (err) {
        if (active) toast.error(getApiErrorMessage(err, 'Không tải được lịch sử tin nhắn'))
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [conversationId, onRead])

  useEffect(() => {
    if (!loading) bottomRef.current?.scrollIntoView({ behavior: 'auto' })
  }, [loading])

  useEffect(() => {
    if (!isAuthenticated) return
    const socket = connectInternalSocket()
    if (!socket) return

    let active = true
    let hasConnectedOnce = false

    const resyncLatest = async () => {
      try {
        const page = await chatService.fetchMessages(conversationId, { limit: 30 })
        if (!active) return
        setMessages((prev) => {
          const seen = new Set(prev.map((m) => m._id))
          const incoming = page.messages.filter((m) => !seen.has(m._id))
          if (incoming.length === 0) return prev
          return [...prev, ...incoming].sort(
            (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
          )
        })
        onRead(conversationId)
        void chatService.markRead(conversationId).catch(() => {})
      } catch {
        // Đồng bộ lại nền thất bại tạm thời: bỏ qua
      }
    }

    const join = () => {
      socket.emit('chat:join', { conversationId })
      if (hasConnectedOnce) {
        void resyncLatest()
      }
      hasConnectedOnce = true
    }

    const onMessage = (p: { conversationId: string; message: ChatMessage }) => {
      if (p.conversationId !== conversationId) return
      const shouldStick =
        (p.message.senderType === 'user' && String(p.message.senderId) === String(userId)) ||
        isNearBottom()
      setMessages((prev) =>
        prev.some((m) => m._id === p.message._id) ? prev : [...prev, p.message]
      )
      if (p.message.senderType !== 'user' || String(p.message.senderId) !== String(userId)) {
        void chatService.markRead(conversationId).catch(() => {})
      }
      if (shouldStick) scrollToBottom()
    }

    const onReadEvent = (p: ReadPayload) => {
      if (p.conversationId !== conversationId) return
      const { principalType, principalId, readAt } = p
      setMessages((prev) =>
        prev.map((m) =>
          m.readBy.some(
            (r) => r.principalType === principalType && r.principalId === principalId
          )
            ? m
            : { ...m, readBy: [...m.readBy, { principalType, principalId, readAt }] }
        )
      )
    }

    socket.on('connect', join)
    socket.on('chat:message', onMessage)
    socket.on('chat:read', onReadEvent)
    if (socket.connected) join()

    return () => {
      active = false
      if (socket.connected) socket.emit('chat:leave', { conversationId })
      socket.off('connect', join)
      socket.off('chat:message', onMessage)
      socket.off('chat:read', onReadEvent)
    }
  }, [isAuthenticated, conversationId, userId, onRead])

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return
    setLoadingMore(true)
    try {
      const page = await chatService.fetchMessages(conversationId, {
        before: nextCursor,
        limit: 30,
      })
      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m._id))
        return [...page.messages.filter((m) => !seen.has(m._id)), ...prev]
      })
      setHasMore(page.hasMore)
      setNextCursor(page.nextCursor)
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Không tải thêm được tin nhắn cũ'))
    } finally {
      setLoadingMore(false)
    }
  }

  /** Trả về true nếu gửi thành công. */
  const send = async (text: string) => {
    if (inFlightRef.current) return false
    inFlightRef.current = true
    setSending(true)
    try {
      const sent = await chatService.sendMessage(conversationId, text)
      setMessages((prev) => (prev.some((m) => m._id === sent._id) ? prev : [...prev, sent]))
      scrollToBottom()
      return true
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Không gửi được tin nhắn'))
      return false
    } finally {
      inFlightRef.current = false
      setSending(false)
    }
  }

  return {
    messages,
    hasMore,
    loading,
    loadingMore,
    sending,
    scrollContainerRef,
    bottomRef,
    loadMore,
    send,
  }
}
