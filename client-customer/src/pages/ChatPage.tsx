import {
  AlertTriangle,
  CheckCheck,
  Headphones,
  UserCheck,
  Wifi,
  WifiOff,
  Send,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { portalChatService } from '../services/portalChatService'
import { connectPortalSocket } from '../services/socketClient'
import { useMobileComposerStore } from '../stores/useMobileComposerStore'
import { usePortalAuthStore } from '../stores/usePortalAuthStore'
import type { ChatMessage, PortalConversation } from '../types/chat'
import { getApiErrorMessage } from '../utils/apiError'

const PORTAL_COMPOSER_ID = 'portal-chat'

const formatTime = (iso: string) => {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  })
}

const ROLE_LABEL: Record<string, string> = {
  pm: 'Kĩ thuật',
  sales: 'Kinh doanh',
  support: 'Hỗ trợ',
  admin: 'Hỗ trợ',
  customer: 'Khách hàng',
}

export function ChatPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const customer = usePortalAuthStore((s) => s.customer)
  const customerId = customer?._id ?? null
  const isAuthenticated = usePortalAuthStore((s) => Boolean(s.accessToken && s.customer))

  const [conversation, setConversation] = useState<PortalConversation | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [sending, setSending] = useState(false)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState('')

  const inFlightRef = useRef(false)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const bottomRef = useRef<HTMLDivElement | null>(null)
  const desktopInputRef = useRef<HTMLTextAreaElement | null>(null)
  const conversationId = conversation?._id || null
  const setComposer = useMobileComposerStore((s) => s.setComposer)
  const clearIfMatch = useMobileComposerStore((s) => s.clearIfMatch)

  const isNearBottom = () => {
    const el = scrollContainerRef.current
    if (!el) return true
    return el.scrollHeight - el.scrollTop - el.clientHeight < 120
  }

  useEffect(() => {
    if (!isAuthenticated || !customerId) return
    let active = true
    const load = async () => {
      setLoading(true)
      setError(null)
      try {
        const [conv, page] = await Promise.all([
          portalChatService.fetchConversation(),
          portalChatService.fetchMessages({ limit: 30 }),
        ])
        if (!active) return
        setConversation(conv)
        setMessages(page.messages)
        setHasMore(page.hasMore)
        setNextCursor(page.nextCursor)
        if (conv.unreadCount > 0) {
          void portalChatService.markRead().catch(() => {})
        }
      } catch (err) {
        if (!active) return
        setError(getApiErrorMessage(err, 'Không tải được nhóm trò chuyện'))
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [isAuthenticated, customerId])

  useEffect(() => {
    if (!conversationId || !isAuthenticated) return
    const socket = connectPortalSocket()
    if (!socket) return

    let active = true
    let hasConnectedOnce = false

    const resyncLatest = async () => {
      try {
        const page = await portalChatService.fetchMessages({ limit: 30 })
        if (!active) return
        setMessages((prev) => {
          const seen = new Set(prev.map((m) => m._id))
          const incoming = page.messages.filter((m) => !seen.has(m._id))
          if (incoming.length === 0) return prev
          return [...prev, ...incoming].sort(
            (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
          )
        })
        void portalChatService.markRead().catch(() => {})
      } catch {
        // Bỏ qua lỗi đồng bộ nền tạm thời
      }
    }

    const joinRoom = () => {
      socket.emit('chat:join', { conversationId }, (ack?: { ok?: boolean }) => {
        if (!active) return
        setConnected(ack ? Boolean(ack.ok) : true)
      })
      if (hasConnectedOnce) void resyncLatest()
      hasConnectedOnce = true
    }
    const handleDisconnect = () => setConnected(false)
    const handleMessage = (payload: { conversationId: string; message: ChatMessage }) => {
      if (payload.conversationId !== conversationId) return
      const shouldStick = payload.message.senderType === 'customer' || isNearBottom()
      setMessages((prev) =>
        prev.some((m) => m._id === payload.message._id) ? prev : [...prev, payload.message]
      )
      if (payload.message.senderType !== 'customer') {
        void portalChatService.markRead().catch(() => {})
      }
      if (shouldStick) {
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        requestAnimationFrame(() =>
          bottomRef.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' })
        )
      }
    }
    const handleRead = (payload: {
      conversationId: string
      principalType: 'customer' | 'user'
      principalId: string | null
      readAt: string
    }) => {
      if (payload.conversationId !== conversationId) return
      setMessages((prev) =>
        prev.map((m) => {
          const already = m.readBy.some(
            (r) => r.principalType === payload.principalType && r.principalId === payload.principalId
          )
          if (already) return m
          return {
            ...m,
            readBy: [
              ...m.readBy,
              {
                principalType: payload.principalType,
                principalId: payload.principalId,
                readAt: payload.readAt,
              },
            ],
          }
        })
      )
    }

    socket.on('connect', joinRoom)
    socket.on('disconnect', handleDisconnect)
    socket.on('chat:message', handleMessage)
    socket.on('chat:read', handleRead)

    if (socket.connected) joinRoom()

    return () => {
      active = false
      if (socket.connected) socket.emit('chat:leave', { conversationId })
      socket.off('connect', joinRoom)
      socket.off('disconnect', handleDisconnect)
      socket.off('chat:message', handleMessage)
      socket.off('chat:read', handleRead)
    }
  }, [conversationId, isAuthenticated])

  useEffect(() => {
    if (!loading) {
      bottomRef.current?.scrollIntoView({ behavior: 'auto' })
    }
  }, [loading])

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return
    const container = scrollContainerRef.current
    const prevScrollHeight = container?.scrollHeight ?? 0
    const prevScrollTop = container?.scrollTop ?? 0
    setLoadingMore(true)
    try {
      const page = await portalChatService.fetchMessages({ before: nextCursor, limit: 30 })
      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m._id))
        const older = page.messages.filter((m) => !seen.has(m._id))
        return [...older, ...prev]
      })
      setHasMore(page.hasMore)
      setNextCursor(page.nextCursor)
      if (container) {
        requestAnimationFrame(() => {
          container.scrollTop = container.scrollHeight - prevScrollHeight + prevScrollTop
        })
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Không tải thêm được tin nhắn cũ'))
    } finally {
      setLoadingMore(false)
    }
  }

  const sendMessage = useCallback(
    async (rawText: string): Promise<boolean> => {
      const text = rawText.trim()
      if (!text || inFlightRef.current) return false
      inFlightRef.current = true
      setSending(true)
      try {
        const sent = await portalChatService.sendMessage(text)
        setMessages((prev) => (prev.some((m) => m._id === sent._id) ? prev : [...prev, sent]))
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        requestAnimationFrame(() =>
          bottomRef.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' })
        )
        return true
      } catch (err) {
        toast.error(getApiErrorMessage(err, 'Không gửi được tin nhắn'))
        return false
      } finally {
        inFlightRef.current = false
        setSending(false)
      }
    },
    []
  )

  const handleBack = useCallback(() => {
    if (location.key !== 'default') navigate(-1)
    else navigate('/services')
  }, [location.key, navigate])

  const sendRef = useRef(sendMessage)
  const backRef = useRef(handleBack)
  useEffect(() => {
    sendRef.current = sendMessage
    backRef.current = handleBack
  }, [sendMessage, handleBack])

  useEffect(() => {
    setComposer({
      conversationId: PORTAL_COMPOSER_ID,
      sending,
      placeholder: 'Nhập tin nhắn...',
      onSend: (text) => sendRef.current(text),
      onBack: () => backRef.current(),
    })
  }, [sending, setComposer])

  useEffect(() => () => clearIfMatch(PORTAL_COMPOSER_ID), [clearIfMatch])

  const syncDesktopHeight = (el: HTMLTextAreaElement | null) => {
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`
  }

  const handleSend = async (e: FormEvent) => {
    e.preventDefault()
    const sentDraft = draft
    const ok = await sendMessage(sentDraft)
    if (ok) {
      setDraft((prev) => (prev === sentDraft ? '' : prev))
      if (desktopInputRef.current && desktopInputRef.current.value === sentDraft) {
        desktopInputRef.current.style.height = 'auto'
        desktopInputRef.current.focus()
      }
    }
  }

  const supportMembers = (conversation?.participants || []).filter((p) => p.role !== 'customer')

  return (
    <div className="surface flex min-h-0 flex-col overflow-hidden max-md:fixed max-md:inset-x-0 max-md:top-14 max-md:bottom-0 max-md:z-30 max-md:rounded-none! max-md:border-0! max-md:shadow-none! md:h-[calc(100dvh-8rem)] md:min-h-128">
      <header className="flex shrink-0 items-center gap-2 border-b border-primary/25 bg-primary/12 px-4 py-3 md:px-5">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-semibold text-fg">Nhóm trao đổi hỗ trợ</h1>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-muted">
            {supportMembers.length > 0 ? (
              supportMembers.map((member) => (
                <span
                  key={member._id}
                  className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] text-fg-soft"
                >
                  {(member.supportRole ?? member.role) === 'pm' ? (
                    <UserCheck className="size-3 text-primary" aria-hidden />
                  ) : (
                    <Headphones className="size-3 text-primary" aria-hidden />
                  )}
                  {ROLE_LABEL[member.supportRole ?? member.role] || 'Hỗ trợ'}: {member.displayName}
                </span>
              ))
            ) : (
              <span>Chưa gán nhân viên phụ trách</span>
            )}
          </div>
        </div>

        <span
          title={connected ? 'Trực tuyến' : 'Đang kết nối...'}
          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
            connected
              ? 'border-success/30 bg-success/10 text-success'
              : 'border-line bg-surface text-fg-muted'
          }`}
        >
          {connected ? <Wifi className="size-3" aria-hidden /> : <WifiOff className="size-3" aria-hidden />}
          <span className="hidden sm:inline">{connected ? 'Trực tuyến' : 'Đang kết nối...'}</span>
          <span className="sm:hidden">{connected ? 'Live' : 'Chờ...'}</span>
        </span>
      </header>

      {conversation && !conversation.hasAssignedSupport && (
        <div className="alert-warning mx-4 mt-3 flex items-start gap-2 rounded-lg text-xs">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            Tài khoản của bạn chưa được gán nhân viên Kinh doanh / Kĩ thuật phụ trách. Tin nhắn vẫn
            được lưu lại để đội ngũ phản hồi khi tiếp nhận.
          </span>
        </div>
      )}

      {error && (
        <div role="alert" className="alert-error m-4 text-xs">
          {error}
        </div>
      )}

      <div
        ref={scrollContainerRef}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4 max-md:pb-[calc(var(--mobile-composer-h,5.5rem)+1rem+env(safe-area-inset-bottom))]"
      >
        {hasMore && (
          <div className="text-center">
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void handleLoadMore()}
              className="btn btn-ghost text-xs"
            >
              {loadingMore ? 'Đang tải...' : 'Tải tin nhắn cũ hơn'}
            </button>
          </div>
        )}

        {loading ? (
          <div className="space-y-3 py-4" role="status" aria-label="Đang tải lịch sử trò chuyện">
            <div className="shimmer h-12 w-3/5 rounded-2xl" />
            <div className="shimmer ml-auto h-10 w-2/5 rounded-2xl" />
            <div className="shimmer h-14 w-1/2 rounded-2xl" />
          </div>
        ) : messages.length === 0 ? (
          <div className="py-12 text-center text-sm text-fg-muted">
            Chưa có tin nhắn nào. Hãy gửi lời chào tới đội ngũ phụ trách!
          </div>
        ) : (
          messages.map((msg) => {
            const isMine =
              msg.senderType === 'customer' && String(msg.senderId) === String(customer?._id)
            const readByOthers = msg.readBy.some(
              (r) => !(r.principalType === 'customer' && String(r.principalId) === String(customer?._id))
            )
            return (
              <div
                key={msg._id}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                {!isMine && (
                  <span className="mb-1 text-[11px] font-medium text-fg-muted">
                    {msg.senderName}
                    {msg.senderRole ? ` · ${ROLE_LABEL[msg.senderRole] || msg.senderRole}` : ''}
                  </span>
                )}
                <div
                  className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap wrap-break-word ${
                    isMine
                      ? 'bg-primary text-on-solid rounded-br-sm'
                      : 'border border-line bg-subtle text-fg rounded-bl-sm'
                  }`}
                >
                  {msg.body}
                </div>
                <div className="mt-1 flex items-center gap-1 text-[11px] text-fg-muted tabular-nums">
                  <span>{formatTime(msg.createdAt)}</span>
                  {isMine && readByOthers && (
                    <span className="inline-flex items-center gap-0.5 text-success">
                      <CheckCheck className="size-3" aria-hidden />
                      Đã xem
                    </span>
                  )}
                </div>
              </div>
            )
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Mobile dùng LiquidBottomBar morph thành Chat Composer nên chỉ hiện composer riêng trên desktop */}
      <form
        onSubmit={(e) => void handleSend(e)}
        className="hidden shrink-0 border-t border-line bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:block"
      >
        <div className="flex items-end gap-2">
          <textarea
            ref={desktopInputRef}
            rows={1}
            maxLength={2000}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value)
              syncDesktopHeight(e.target)
            }}
            onKeyDown={(e) => {
              // Trên cảm ứng: Enter xuống dòng; tránh gửi nhầm khi đang gõ dấu tiếng Việt
              const isTouch = window.matchMedia('(pointer: coarse)').matches
              if (e.key === 'Enter' && !e.shiftKey && !isTouch && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void handleSend(e)
              }
            }}
            placeholder="Nhập tin nhắn..."
            aria-label="Nhập tin nhắn hỗ trợ"
            className="field max-h-32 min-h-10 resize-none overflow-y-auto text-base md:text-sm"
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            className="btn btn-primary h-10 shrink-0 px-4"
            aria-label="Gửi tin nhắn"
          >
            <Send className="size-4" aria-hidden />
            <span className="hidden sm:inline">{sending ? 'Đang gửi...' : 'Gửi'}</span>
          </button>
        </div>
      </form>
    </div>
  )
}

export default ChatPage
