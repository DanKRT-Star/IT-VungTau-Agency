import { TicketCheck } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTicketConfig } from '../../hooks/useTicketConfig'
import { ticketService } from '../../services/ticketService'
import type { TicketItem, TicketType } from '../../types/ticket'
import { TICKET_TYPE_LABELS } from '../../utils/ticket'

interface Props {
  type: Extract<TicketType, 'PROJECT_CREATE' | 'SERVICE_ADD' | 'SERVICE_RENEW' | 'SERVICE_CANCEL'>
  customerId?: string
  projectId?: string
  action?: 'CANCEL' | 'UNDO_CANCEL'
  value: string
  onChange: (ticketId: string) => void
  onSelectTicket?: (ticket: TicketItem | null) => void
  onRequiredChange?: (required: boolean) => void
  label?: string
  helperText?: string
  allowWithoutCustomer?: boolean
  initialTicketId?: string
}

export function ApprovedTicketPicker({
  type,
  customerId,
  projectId,
  action,
  value,
  onChange,
  onSelectTicket,
  onRequiredChange,
  label,
  helperText,
  allowWithoutCustomer = false,
  initialTicketId,
}: Props) {
  const { requireServiceTicket } = useTicketConfig()
  const [tickets, setTickets] = useState<TicketItem[]>([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const appliedInitialRef = useRef<string | null>(null)
  const onSelectRef = useRef(onSelectTicket)
  const onChangeRef = useRef(onChange)

  useEffect(() => {
    onSelectRef.current = onSelectTicket
    onChangeRef.current = onChange
  })

  useEffect(() => {
    onRequiredChange?.(requireServiceTicket)
  }, [requireServiceTicket, onRequiredChange])

  const ready =
    type === 'PROJECT_CREATE'
      ? allowWithoutCustomer || Boolean(customerId)
      : Boolean(projectId)

  const valueRef = useRef(value)
  useEffect(() => {
    valueRef.current = value
  }, [value])

  useEffect(() => {
    let active = true
    if (!ready) {
      return () => {
        active = false
      }
    }

    const load = async () => {
      setLoading(true)
      setLoadError(null)
      try {
        const list = await ticketService.fetchEligibleTickets({
          type,
          ...(customerId && !(type === 'PROJECT_CREATE' && allowWithoutCustomer)
            ? { customerId }
            : {}),
          ...(projectId ? { projectId } : {}),
          ...(action ? { action } : {}),
        })
        if (!active) return
        setTickets(list)

        if (initialTicketId && appliedInitialRef.current !== initialTicketId) {
          const initialMatch = list.find((t) => t._id === initialTicketId) || null
          appliedInitialRef.current = initialTicketId
          if (initialMatch) {
            onChangeRef.current(initialMatch._id)
            onSelectRef.current?.(initialMatch)
            return
          }
        }

        if (valueRef.current && !list.some((t) => t._id === valueRef.current)) {
          onChangeRef.current('')
          onSelectRef.current?.(null)
        }
      } catch {
        if (!active) return
        setTickets([])
        setLoadError('Không tải được danh sách ticket đã duyệt.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [type, customerId, projectId, action, ready, allowWithoutCustomer, initialTicketId])

  const visibleTickets = ready ? tickets : []
  const resolvedLabel = label || `Ticket ${TICKET_TYPE_LABELS[type]} đã duyệt`

  const handleSelect = (nextId: string) => {
    onChange(nextId)
    const found = nextId ? visibleTickets.find((t) => t._id === nextId) || null : null
    onSelectTicket?.(found)
  }

  return (
    <div className="space-y-1.5 rounded-xl border border-line bg-subtle/40 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor={`ticket-picker-${type}-${action ?? 'default'}`}
          className="label mb-0 flex items-center gap-1.5"
        >
          <TicketCheck className="size-4 text-success" aria-hidden />
          <span>
            {resolvedLabel}
            {requireServiceTicket ? ' *' : ' (tùy chọn)'}
          </span>
        </label>
        <Link to="/tickets" className="text-xs font-medium text-primary hover:underline">
          Mở danh sách ticket
        </Link>
      </div>

      <select
        id={`ticket-picker-${type}-${action ?? 'default'}`}
        value={value}
        onChange={(e) => handleSelect(e.target.value)}
        disabled={!ready || loading}
        required={requireServiceTicket}
        className="field"
      >
        <option value="">
          {!ready
            ? 'Vui lòng chọn khách hàng trước'
            : loading
              ? 'Đang tải ticket...'
              : requireServiceTicket
                ? '-- Chọn ticket đã duyệt để tự điền --'
                : '-- Không gắn ticket (tự nhập tay) --'}
        </option>
        {visibleTickets.map((ticket) => (
          <option key={ticket._id} value={ticket._id}>
            {ticket.ticketNumber} · {ticket.title}
            {type === 'PROJECT_CREATE' && allowWithoutCustomer && ticket.customer?.fullName
              ? ` (${ticket.customer.fullName})`
              : ''}
          </option>
        ))}
      </select>

      {helperText && <p className="text-xs text-fg-muted">{helperText}</p>}

      {loadError && <p className="text-xs text-danger">{loadError}</p>}

      {ready && !loading && visibleTickets.length === 0 && (
        <p className={`text-xs ${requireServiceTicket ? 'text-warning' : 'text-fg-muted'}`}>
          {requireServiceTicket
            ? 'Chưa có ticket APPROVED chưa sử dụng nào phù hợp. Vui lòng tạo ticket và nhờ người có quyền duyệt trước khi thực hiện.'
            : 'Chưa có ticket đã duyệt phù hợp (bạn vẫn có thể thực hiện trực tiếp khi chưa bật bắt buộc ticket).'}
        </p>
      )}
    </div>
  )
}
