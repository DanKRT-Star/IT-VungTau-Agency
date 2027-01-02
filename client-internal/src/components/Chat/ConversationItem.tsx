import type { StaffConversationItem } from '../../types/chat'

type Props = {
  item: StaffConversationItem
  isSelected: boolean
  onSelect: (item: StaffConversationItem) => void
}

export function ConversationItem({ item, isSelected, onSelect }: Props) {
  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className={`flex w-full flex-col gap-1 p-3.5 text-left transition-colors ${
        isSelected ? 'bg-primary/10' : 'hover:bg-hover/60'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-semibold text-fg">{item.customer.fullName}</span>
        {item.unreadCount > 0 && (
          <span className="shrink-0 rounded-full bg-danger px-2 py-0.5 text-[11px] font-semibold text-destructive-foreground tabular-nums">
            {item.unreadCount}
          </span>
        )}
      </div>
      <p className="truncate text-xs text-fg-muted">
        {item.lastMessageText
          ? `${item.lastMessageSenderName ? `${item.lastMessageSenderName}: ` : ''}${item.lastMessageText}`
          : 'Chưa có tin nhắn'}
      </p>
      <div className="flex items-center justify-between gap-2 text-[11px] text-fg-muted">
        <span className="truncate">
          {item.supportStaff.length > 0
            ? item.supportStaff.map((s) => s.displayName).join(', ')
            : 'Chưa gán phụ trách'}
        </span>
        {item.lastMessageAt && (
          <span className="shrink-0 tabular-nums">
            {new Date(item.lastMessageAt).toLocaleDateString('vi-VN')}
          </span>
        )}
      </div>
    </button>
  )
}
