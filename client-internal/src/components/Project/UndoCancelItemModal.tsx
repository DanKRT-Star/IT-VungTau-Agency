import { RotateCcw, X as IconX } from 'lucide-react'
import { useCallback, useState, type FormEvent } from 'react'
import { useAuthStore } from '../../stores/useAuthStore'
import { useProjectStore } from '../../stores/useProjectStore'
import type { ProjectServiceItem } from '../../types/project'
import type { ServiceTicketPayload, TicketItem } from '../../types/ticket'
import { ApprovedTicketPicker } from '../Ticket/ApprovedTicketPicker'
import { TicketOverrideControl } from '../Ticket/TicketOverrideControl'
import { FormModal } from '../ui/FormModal'

interface Props {
  projectId: string
  item: ProjectServiceItem
  initialTicketId?: string
  onApplyTicketItemId?: (itemId: string) => void
  onClose: () => void
  onDone?: (itemId: string) => void
}

export function UndoCancelItemModal({
  projectId,
  item,
  initialTicketId,
  onApplyTicketItemId,
  onClose,
  onDone,
}: Props) {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin')
  const { undoCancelServiceItem, loading } = useProjectStore()
  const [ticketId, setTicketId] = useState(initialTicketId ?? '')
  const [selectedTicket, setSelectedTicket] = useState<TicketItem | null>(null)
  const [ticketRequired, setTicketRequired] = useState(false)
  const [overrideTicket, setOverrideTicket] = useState(false)
  const [overrideReason, setOverrideReason] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const handleSelectTicket = useCallback(
    (ticket: TicketItem | null) => {
      setSelectedTicket(ticket)
      setOverrideTicket(false)
      setOverrideReason('')
      setError(null)
      if (!ticket || !onApplyTicketItemId) return
      const payload = (ticket.payload ?? {}) as ServiceTicketPayload
      const firstId = (payload.items || []).map((entry) => String(entry.itemId || '')).find(Boolean)
      if (firstId) onApplyTicketItemId(firstId)
    },
    [onApplyTicketItemId]
  )

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!item._id) return
    setError(null)
    if (ticketRequired && !ticketId) {
      setError('Vui lòng chọn ticket rút yêu cầu hủy đã được duyệt.')
      return
    }
    if (isAdmin && selectedTicket && overrideTicket && !overrideReason.trim()) {
      setError('Vui lòng nhập lý do ghi đè thông tin đã duyệt trong ticket.')
      return
    }
    const updated = await undoCancelServiceItem(projectId, item._id, {
      ...(reason.trim() ? { reason: reason.trim() } : {}),
      ...(ticketId ? { ticketId } : {}),
      ...(isAdmin && selectedTicket && overrideTicket
        ? { overrideTicket: true, overrideReason: overrideReason.trim() }
        : {}),
    })
    if (updated) {
      onDone?.(item._id)
      onClose()
    } else {
      setError(useProjectStore.getState().error || 'Không thể bỏ yêu cầu hủy gói này')
    }
  }

  return (
    <FormModal
      title={`Bỏ yêu cầu hủy: ${item.packageName}`}
      description="Gói dịch vụ sẽ tiếp tục hoạt động bình thường và được nhắc gia hạn khi tới kỳ."
      onClose={onClose}
      maxWidth="max-w-md"
      busy={loading}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <ApprovedTicketPicker
          type="SERVICE_CANCEL"
          projectId={projectId}
          action="UNDO_CANCEL"
          initialTicketId={initialTicketId}
          value={ticketId}
          onChange={setTicketId}
          onSelectTicket={handleSelectTicket}
          onRequiredChange={setTicketRequired}
          label="Bước 1: Ticket rút yêu cầu hủy đã duyệt"
          helperText="Chọn ticket để tự động chọn đúng gói cần bỏ hủy."
        />

        {selectedTicket && (
          <TicketOverrideControl
            ticket={selectedTicket}
            isAdmin={isAdmin}
            overrideTicket={overrideTicket}
            overrideReason={overrideReason}
            onToggleOverride={setOverrideTicket}
            onChangeReason={setOverrideReason}
            lockedFieldsNote="gói dịch vụ được phép bỏ hủy"
          />
        )}

        <div>
          <label htmlFor="undo-cancel-reason" className="label">
            Ghi chú (không bắt buộc)
          </label>
          <input
            id="undo-cancel-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="VD: Khách xác nhận tiếp tục sử dụng gói"
            className="field"
          />
        </div>

        {error && (
          <div role="alert" className="alert-error">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} disabled={loading} className="gap-1.5 btn btn-ghost text-sm">
            <IconX className="size-4 shrink-0" aria-hidden />
            <span>Hủy</span>
          </button>
          <button type="submit" disabled={loading} className="gap-1.5 btn btn-primary text-sm">
            <RotateCcw className="size-4 shrink-0" aria-hidden />
            <span>{loading ? 'Đang xử lý...' : 'Xác nhận bỏ hủy'}</span>
          </button>
        </div>
      </form>
    </FormModal>
  )
}
