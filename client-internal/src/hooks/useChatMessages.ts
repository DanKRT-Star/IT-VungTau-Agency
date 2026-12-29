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
  const accessToken = useAuthStore((s) => s.accessToken)

  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [sending, setSending] = useState(false)
  const bottomRef = useRef<HTMLDivElement | null>(null)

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
    if (!accessToken) return
    const socket = connectInternalSocket()
    if (!socket) return

    const join = () => socket.emit('chat:join', { conversationId })

    const onMessage = (p: { conversationId: string; message: ChatMessage }) => {
      if (p.conversationId !== conversationId) return
      setMessages((prev) =>
        prev.some((m) => m._id === p.message._id) ? prev : [...prev, p.message]
      )
      if (p.message.senderType !== 'user' || String(p.message.senderId) !== String(userId)) {
        void chatService.markRead(conversationId).catch(() => {})
      }
      scrollToBottom()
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
      socket.emit('chat:leave', { conversationId })
      socket.off('connect', join)
      socket.off('chat:message', onMessage)
      socket.off('chat:read', onReadEvent)
    }
  }, [accessToken, conversationId, userId])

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
    if (sending) return false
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
      setSending(false)
    }
  }

  return { messages, hasMore, loading, loadingMore, sending, bottomRef, loadMore, send }
}
