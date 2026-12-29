import type { TicketStatus, TicketType } from '../../types/ticket'
import { TICKET_STATUS_META, TICKET_TYPE_LABELS } from '../../utils/ticket'
import { Badge, type BadgeTone } from '../ui/Badge'

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  const meta = TICKET_STATUS_META[status] ?? { label: status, tone: 'neutral' as BadgeTone }
  return <Badge tone={meta.tone}>{meta.label}</Badge>
}

export function TicketTypeBadge({ type }: { type: TicketType }) {
  const label = TICKET_TYPE_LABELS[type] ?? type
  const tone: BadgeTone =
    type === 'PROFILE_CHANGE'
      ? 'warning'
      : type === 'INVOICE_PAYMENT'
        ? 'info'
        : 'neutral'
  return (
    <Badge tone={tone} rounded="md" size="sm">
      {label}
    </Badge>
  )
}
