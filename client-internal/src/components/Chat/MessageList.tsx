import type { RefObject } from 'react'
import { useAuthStore } from '../../stores/useAuthStore'
import type { ChatMessage } from '../../types/chat'
import { MessageBubble } from './MessageBubble'

type Props = {
  messages: ChatMessage[]
  loading: boolean
  hasMore: boolean
  loadingMore: boolean
  onLoadMore: () => void
  bottomRef: RefObject<HTMLDivElement | null>
}

export function MessageList({
  messages,
  loading,
  hasMore,
  loadingMore,
  onLoadMore,
  bottomRef,
}: Props) {
  const userId = useAuthStore((s) => s.user?._id)

  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4 max-md:pb-[calc(5.5rem+env(safe-area-inset-bottom))]">
      {hasMore && (
        <div className="text-center">
          <button
            type="button"
            disabled={loadingMore}
            onClick={onLoadMore}
            className="btn btn-ghost text-xs"
          >
            {loadingMore ? 'Đang tải...' : 'Tải tin nhắn cũ hơn'}
          </button>
        </div>
      )}

      {loading ? (
        <p className="py-8 text-center text-sm text-fg-muted">Đang tải tin nhắn...</p>
      ) : messages.length === 0 ? (
        <p className="py-12 text-center text-sm text-fg-muted">
          Chưa có tin nhắn nào trong nhóm này.
        </p>
      ) : (
        messages.map((msg) => (
          <MessageBubble
            key={msg._id}
            message={msg}
            isMine={msg.senderType === 'user' && String(msg.senderId) === String(userId)}
          />
        ))
      )}
      <div ref={bottomRef} />
    </div>
  )
}
