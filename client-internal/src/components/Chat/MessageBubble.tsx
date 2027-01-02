import { CheckCheck } from 'lucide-react'
import type { ChatMessage } from '../../types/chat'
import { getRoleLabel } from '../../utils/roleLabel'

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  })

export function MessageBubble({ message, isMine }: { message: ChatMessage; isMine: boolean }) {
  const readByCustomer = message.readBy.some((r) => r.principalType === 'customer')

  return (
    <div className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
      {!isMine && (
        <span className="mb-1 text-[11px] font-medium text-fg-muted">
          {message.senderName}
          {' · '}
          {message.senderType === 'customer'
            ? 'Khách hàng'
            : message.senderRole
              ? getRoleLabel(message.senderRole)
              : 'Nhân sự'}
        </span>
      )}
      <div
        className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap wrap-break-word ${
          isMine
            ? 'rounded-br-sm bg-primary text-primary-foreground'
            : message.senderType === 'customer'
              ? 'rounded-bl-sm border border-primary/25 bg-primary/5 text-fg'
              : 'rounded-bl-sm border border-line bg-subtle text-fg'
        }`}
      >
        {message.body}
      </div>
      <div className="mt-1 flex items-center gap-1 text-[11px] text-fg-muted tabular-nums">
        <span>{formatTime(message.createdAt)}</span>
        {isMine && readByCustomer && (
          <span className="inline-flex items-center gap-0.5 text-success">
            <CheckCheck className="size-3" aria-hidden />
            Khách đã xem
          </span>
        )}
      </div>
    </div>
  )
}
