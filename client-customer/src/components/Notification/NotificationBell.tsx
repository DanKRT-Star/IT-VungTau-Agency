import { Bell, CheckCheck, MessageCircle, PackageCheck, ReceiptText, TicketCheck } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { LoadingState } from '../LoadingState'
import { portalNotificationService } from '../../services/notificationService'
import { connectPortalSocket } from '../../services/socketClient'
import { usePortalAuthStore } from '../../stores/usePortalAuthStore'
import type { NotificationItem, NotificationType } from '../../types/notification'
import { isSafeInternalLink } from '../../utils/url'

const formatTimeAgo = (iso: string) => {
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return '-'
  const diffSec = Math.max(0, Math.floor((Date.now() - parsed.getTime()) / 1000))
  if (diffSec < 60) return 'Vừa xong'
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} phút trước`
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} giờ trước`
  return parsed.toLocaleDateString('vi-VN')
}

const renderTypeIcon = (type: NotificationType) => {
  if (type === 'CHAT_MESSAGE') {
    return <MessageCircle className="size-4 text-primary" aria-hidden />
  }
  if (type === 'INVOICE_PAID') {
    return <ReceiptText className="size-4 text-success" aria-hidden />
  }
  if (type === 'PROJECT_HANDOVER') {
    return <PackageCheck className="size-4 text-primary" aria-hidden />
  }
  return <TicketCheck className="size-4 text-warning" aria-hidden />
}

export function NotificationBell() {
  const navigate = useNavigate()
  const customerId = usePortalAuthStore((s) => s.customer?._id ?? null)
  const isAuthenticated = usePortalAuthStore((s) => Boolean(s.accessToken && s.customer))
  const containerRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const markingAllRef = useRef(false)

  const [open, setOpen] = useState(false)
  const [panelPos, setPanelPos] = useState<{ top: number; right: number }>({ top: 64, right: 12 })
  const [items, setItems] = useState<NotificationItem[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    if (!isAuthenticated || !customerId) return
    let active = true
    const load = async () => {
      setLoading(true)
      try {
        const res = await portalNotificationService.fetchNotifications({ limit: 20 })
        if (!active) return
        setItems(res.items)
        setUnreadCount(res.unreadCount)
        setHasMore(res.hasMore)
        setNextCursor(res.nextCursor)
      } catch {
        // Không chặn giao diện nếu lỗi tải nền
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
    if (!isAuthenticated || !customerId) return
    const socket = connectPortalSocket()
    if (!socket) return

    let active = true
    let hasConnectedOnce = false

    const resync = async () => {
      try {
        const res = await portalNotificationService.fetchNotifications({ limit: 20 })
        if (!active) return
        setItems((prev) => {
          const freshById = new Map(res.items.map((row) => [row._id, row]))
          const freshIds = new Set(res.items.map((row) => row._id))
          return [...freshById.values(), ...prev.filter((row) => !freshIds.has(row._id))]
        })
        setUnreadCount(res.unreadCount)
      } catch {
        // Bỏ qua lỗi đồng bộ nền tạm thời
      }
    }

    const onConnect = () => {
      if (hasConnectedOnce) void resync()
      hasConnectedOnce = true
    }

    const onNew = (payload: { notification: NotificationItem; unreadCount: number }) => {
      setItems((prev) =>
        prev.some((item) => item._id === payload.notification._id)
          ? prev
          : [payload.notification, ...prev]
      )
      setUnreadCount(payload.unreadCount)
      toast.info(payload.notification.title, {
        description: payload.notification.body || undefined,
        duration: 3500,
      })
    }

    const onRead = (payload: { notificationId: string; readAt: string; unreadCount: number }) => {
      setItems((prev) =>
        prev.map((item) =>
          item._id === payload.notificationId ? { ...item, readAt: payload.readAt } : item
        )
      )
      setUnreadCount(payload.unreadCount)
    }

    const onReadAll = (payload: { readAt: string }) => {
      setItems((prev) =>
        prev.map((item) => (item.readAt ? item : { ...item, readAt: payload.readAt }))
      )
      setUnreadCount(0)
    }

    socket.on('connect', onConnect)
    socket.on('notification:new', onNew)
    socket.on('notification:read', onRead)
    socket.on('notification:read_all', onReadAll)
    if (socket.connected) onConnect()

    return () => {
      active = false
      socket.off('connect', onConnect)
      socket.off('notification:new', onNew)
      socket.off('notification:read', onRead)
      socket.off('notification:read_all', onReadAll)
    }
  }, [isAuthenticated, customerId])

  useEffect(() => {
    if (!open) return
    const updatePosition = () => {
      if (window.innerWidth < 640 || !buttonRef.current) {
        setPanelPos({ top: 64, right: 12 })
        return
      }
      const rect = buttonRef.current.getBoundingClientRect()
      setPanelPos({
        top: Math.round(rect.bottom + 8),
        right: Math.max(12, Math.round(window.innerWidth - rect.right)),
      })
    }
    updatePosition()

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (!containerRef.current?.contains(target) && !panelRef.current?.contains(target)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const handleItemClick = (item: NotificationItem) => {
    setOpen(false)
    if (!item.readAt) {
      void portalNotificationService
        .markRead(item._id)
        .then((res) => {
          setItems((prev) => prev.map((row) => (row._id === item._id ? res.notification : row)))
          setUnreadCount(res.unreadCount)
        })
        .catch(() => {
          // Bỏ qua lỗi đánh dấu đã đọc
        })
    }
    if (isSafeInternalLink(item.link)) {
      navigate(item.link)
    }
  }

  const handleMarkAllRead = async () => {
    if (markingAllRef.current) return
    markingAllRef.current = true
    try {
      await portalNotificationService.markAllRead()
      const nowIso = new Date().toISOString()
      setItems((prev) => prev.map((row) => (row.readAt ? row : { ...row, readAt: nowIso })))
      setUnreadCount(0)
    } catch {
      toast.error('Không thể đánh dấu tất cả đã đọc.')
    } finally {
      markingAllRef.current = false
    }
  }

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return
    setLoadingMore(true)
    try {
      const res = await portalNotificationService.fetchNotifications({
        before: nextCursor,
        limit: 20,
      })
      setItems((prev) => {
        const seen = new Set(prev.map((i) => i._id))
        return [...prev, ...res.items.filter((i) => !seen.has(i._id))]
      })
      setHasMore(res.hasMore)
      setNextCursor(res.nextCursor)
      setUnreadCount(res.unreadCount)
    } catch {
      toast.error('Không tải thêm được thông báo.')
    } finally {
      setLoadingMore(false)
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="relative btn btn-ghost size-9 px-0 py-0"
        aria-label={unreadCount > 0 ? `Thông báo (${unreadCount} chưa đọc)` : 'Thông báo'}
        aria-expanded={open}
        title="Thông báo"
      >
        <Bell className="size-4" aria-hidden />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex min-w-4.5 items-center justify-center rounded-full bg-danger px-1 text-[10px] leading-4 font-semibold text-destructive-foreground tabular-nums">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            data-glass-popover
            aria-label="Danh sách thông báo"
            style={{ top: panelPos.top, right: panelPos.right }}
            className="fixed z-50 flex max-h-[min(32rem,calc(100dvh-5.5rem))] w-[min(23rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border border-line-strong bg-surface shadow-xl shadow-overlay/25"
          >
            <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
              <h2 className="text-sm font-semibold text-fg">
                Thông báo{unreadCount > 0 ? ` (${unreadCount})` : ''}
              </h2>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleMarkAllRead()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  <CheckCheck className="size-3.5" aria-hidden />
                  <span>Đọc tất cả</span>
                </button>
              )}
            </div>

            <div className="min-h-0 flex-1 divide-y divide-line overflow-y-auto overscroll-contain">
              {loading && items.length === 0 ? (
                <LoadingState variant="inline" label="Đang tải thông báo..." className="py-8" />
              ) : items.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-1.5 p-8 text-center text-fg-muted">
                  <Bell className="size-6 opacity-50" aria-hidden />
                  <p className="text-xs">Bạn chưa có thông báo nào.</p>
                </div>
              ) : (
                items.map((item) => {
                  const unread = !item.readAt
                  return (
                    <button
                      key={item._id}
                      type="button"
                      onClick={() => handleItemClick(item)}
                      className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-hover/70 ${
                        unread ? 'bg-primary/5' : ''
                      }`}
                    >
                      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface">
                        {renderTypeIcon(item.type)}
                      </span>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-start justify-between gap-2">
                          <p
                            className={`text-xs leading-snug wrap-break-word ${
                              unread ? 'font-semibold text-fg' : 'font-medium text-fg-soft'
                            }`}
                          >
                            {item.title}
                          </p>
                          {unread && (
                            <span
                              role="img"
                              className="mt-1 size-2 shrink-0 rounded-full bg-primary"
                              aria-label="Chưa đọc"
                            />
                          )}
                        </div>
                        {item.body && (
                          <p className="line-clamp-2 text-xs text-fg-muted">{item.body}</p>
                        )}
                        <p className="text-[11px] text-fg-muted tabular-nums">
                          {formatTimeAgo(item.createdAt)}
                        </p>
                      </div>
                    </button>
                  )
                })
              )}

              {hasMore && (
                <div className="p-2 text-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void handleLoadMore()}
                    className="btn btn-ghost w-full text-xs"
                  >
                    {loadingMore ? 'Đang tải...' : 'Xem thông báo cũ hơn'}
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
