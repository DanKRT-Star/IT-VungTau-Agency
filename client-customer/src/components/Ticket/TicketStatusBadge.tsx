import type { TicketStatus, TicketType } from '../../types/ticket'
import { TICKET_STATUS_META, TICKET_TYPE_LABELS } from '../../utils/ticket'

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  const meta = TICKET_STATUS_META[status] ?? {
    label: status,
    className: 'border-line bg-subtle text-fg-muted',
  }
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${meta.className}`}
    >
      {meta.label}
    </span>
  )
}

export function TicketTypeBadge({ type }: { type: TicketType }) {
  const label = TICKET_TYPE_LABELS[type] ?? type
  const cls =
    type === 'PROFILE_CHANGE'
      ? 'border-warning/30 bg-warning/10 text-warning'
      : type === 'INVOICE_PAYMENT'
        ? 'border-primary/30 bg-primary/10 text-primary'
        : 'border-line bg-subtle text-fg-soft'
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${cls}`}
    >
      {label}
    </span>
  )
}
