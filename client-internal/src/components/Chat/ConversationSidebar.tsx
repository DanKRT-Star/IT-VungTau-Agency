import { MessageCircle, Search, Wifi, WifiOff } from 'lucide-react'
import { useState } from 'react'
import type { StaffConversationItem } from '../../types/chat'
import { ConversationItem } from './ConversationItem'

type Props = {
  conversations: StaffConversationItem[]
  loading: boolean
  error: string | null
  connected: boolean
  selectedCustomerId: string | null
  onSearch: (value: string) => void
  onSelect: (item: StaffConversationItem) => void
  className?: string
}

export function ConversationSidebar({
  conversations,
  loading,
  error,
  connected,
  selectedCustomerId,
  onSearch,
  onSelect,
  className = '',
}: Props) {
  const [input, setInput] = useState('')

  return (
    <aside className={`flex min-h-0 flex-col border-line md:border-r ${className}`}>
      <div className="space-y-2.5 border-b border-line p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MessageCircle className="size-4 text-primary" aria-hidden />
            <h1 className="text-sm font-semibold text-fg">Chat khách hàng</h1>
          </div>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
              connected
                ? 'border-success/30 bg-success/10 text-success'
                : 'border-line bg-subtle text-fg-muted'
            }`}
          >
            {connected ? <Wifi className="size-3" /> : <WifiOff className="size-3" />}
            {connected ? 'Live' : 'Chờ...'}
          </span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            onSearch(input.trim())
          }}
          className="relative"
        >
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-muted"
            aria-hidden
          />
          <input
            type="search"
            value={input}
            onChange={(e) => {
              const value = e.target.value
              setInput(value)
              if (value === '') onSearch('')
            }}
            placeholder="Tìm tên khách hàng, SĐT..."
            className="field h-9 pl-8 text-base md:text-xs"
          />
        </form>
      </div>

      <div className="min-h-0 flex-1 divide-y divide-line overflow-y-auto overscroll-contain max-md:pb-[calc(6rem+env(safe-area-inset-bottom))]">
        {error && <p className="p-3 text-xs text-danger">{error}</p>}
        {loading ? (
          <div className="space-y-2 p-3" role="status" aria-label="Đang tải danh sách">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center gap-2.5">
                <div className="shimmer size-9 shrink-0 rounded-full" />
                <div className="flex-1 space-y-1.5">
                  <div className="shimmer h-3.5 w-28 rounded" />
                  <div className="shimmer h-3 w-40 rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : conversations.length === 0 ? (
          <p className="p-4 text-center text-xs text-fg-muted">
            Không có khách hàng nào trong phạm vi phụ trách.
          </p>
        ) : (
          conversations.map((item) => (
            <ConversationItem
              key={item.customer._id}
              item={item}
              isSelected={selectedCustomerId === item.customer._id}
              onSelect={onSelect}
            />
          ))
        )}
      </div>
    </aside>
  )
}
