import { X as IconX } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useAuthStore } from '../../stores/useAuthStore'
import { useProjectStore } from '../../stores/useProjectStore'
import type { ProjectServiceItem } from '../../types/project'
import type { ServiceTicketPayload, TicketItem } from '../../types/ticket'
import { noteSchema } from '../../schemas/forms'
import { formatDate } from '../../utils/format'
import { isExpired } from '../../utils/serviceItem'
import { FormModal } from '../ui/FormModal'
import { ApprovedTicketPicker } from '../Ticket/ApprovedTicketPicker'
import { TicketOverrideControl } from '../Ticket/TicketOverrideControl'
import type { z } from 'zod'

type NoteFormValues = z.infer<typeof noteSchema>

interface Props {
  projectId: string
  items: ProjectServiceItem[]
  initialTicketId?: string
  onApplyTicketItemIds?: (itemIds: string[]) => void
  onClose: () => void
  onItemProcessed: (itemId: string) => void
}

export function CancelSelectedItemsModal({
  projectId,
  items,
  initialTicketId,
  onApplyTicketItemIds,
  onClose,
  onItemProcessed,
}: Props) {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin')
  const { cancelServiceItem, loading } = useProjectStore()
  const [ticketId, setTicketId] = useState(initialTicketId ?? '')
  const [selectedTicket, setSelectedTicket] = useState<TicketItem | null>(null)
  const [ticketRequired, setTicketRequired] = useState(false)
  const [overrideTicket, setOverrideTicket] = useState(false)
  const [overrideReason, setOverrideReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Gói đã hết hạn được hủy ngay; gói đang chạy chỉ báo hủy, chạy đến hết hạn rồi mới hủy
  const expiredCount = items.filter(isExpired).length
  const allExpired = items.length > 0 && expiredCount === items.length
  const hasExpired = expiredCount > 0
  const { register, handleSubmit } = useForm<NoteFormValues>({
    resolver: zodResolver(noteSchema),
    defaultValues: { reason: '' },
  })

  const handleSelectTicket = useCallback(
    (ticket: TicketItem | null) => {
      setSelectedTicket(ticket)
      setOverrideTicket(false)
      setOverrideReason('')
      setError(null)
      if (!ticket || !onApplyTicketItemIds) return
      const payload = (ticket.payload ?? {}) as ServiceTicketPayload
      const firstId = (payload.items || []).map((entry) => String(entry.itemId || '')).find(Boolean)
      if (firstId) onApplyTicketItemIds([firstId])
    },
    [onApplyTicketItemIds]
  )

  const submitCancellation = async ({ reason }: NoteFormValues) => {
    setError(null)
    if (ticketRequired && items.length > 1) {
      setError('Khi bật bắt buộc ticket, mỗi ticket hủy chỉ áp dụng cho 1 gói. Vui lòng chọn hủy từng gói một.')
      return
    }
    if (ticketRequired && !ticketId) {
      setError('Vui lòng chọn ticket hủy gói dịch vụ đã được duyệt.')
      return
    }
    if (isAdmin && selectedTicket && overrideTicket && !overrideReason.trim()) {
      setError('Vui lòng nhập lý do ghi đè thông tin đã duyệt trong ticket.')
      return
    }

    for (const item of items) {
      if (!item._id) continue
      const updated = await cancelServiceItem(projectId, item._id, {
        reason: reason.trim() || undefined,
        ...(ticketId ? { ticketId } : {}),
        ...(isAdmin && selectedTicket && overrideTicket
          ? { overrideTicket: true, overrideReason: overrideReason.trim() }
          : {}),
      })
      if (!updated) {
        setError(useProjectStore.getState().error || `Không thể hủy gói "${item.packageName}"`)
        return
      }
      onItemProcessed(item._id)
    }

    onClose()
  }

  const description = allExpired
    ? 'Các gói đã hết hạn sẽ được hủy ngay.'
    : hasExpired
      ? 'Gói đang chạy hoạt động đến ngày hết hạn, gói đã hết hạn được hủy ngay.'
      : 'Các gói vẫn hoạt động bình thường đến ngày hết hạn.'

  return (
    <FormModal
      title={`Xác nhận hủy ${items.length} gói`}
      description={description}
      onClose={onClose}
      maxWidth="max-w-lg"
      busy={loading}
    >
      <form onSubmit={handleSubmit(submitCancellation)} className="space-y-4">
        <ApprovedTicketPicker
          type="SERVICE_CANCEL"
          projectId={projectId}
          action="CANCEL"
          initialTicketId={initialTicketId}
          value={ticketId}
          onChange={setTicketId}
          onSelectTicket={handleSelectTicket}
          onRequiredChange={setTicketRequired}
          label="Bước 1: Ticket hủy gói dịch vụ đã duyệt"
          helperText="Chọn ticket để tự động chọn đúng gói cần hủy."
        />

        {selectedTicket && (
          <TicketOverrideControl
            ticket={selectedTicket}
            isAdmin={isAdmin}
            overrideTicket={overrideTicket}
            overrideReason={overrideReason}
            onToggleOverride={setOverrideTicket}
            onChangeReason={setOverrideReason}
            lockedFieldsNote="gói dịch vụ được phép hủy"
          />
        )}

        <div className="alert-warning px-3 py-2.5 text-xs leading-relaxed">
          {!allExpired && (
            <p>
              Sau ngày hết hạn, các gói đang chạy sẽ tự chuyển sang trạng thái đã hủy và không còn
              được nhắc gia hạn.
            </p>
          )}
          {hasExpired && (
            <p className={allExpired ? '' : 'mt-1.5'}>
              Các gói đã hết hạn chuyển sang đã hủy ngay. Dự án đang tạm dừng do gói hết hạn có thể
              tự kích hoạt lại, hoặc tự chuyển sang đã hủy nếu mọi gói đều bị hủy và dự án không có
              phí làm web.
            </p>
          )}
        </div>

        <ul className="space-y-2">
          {items.map((item) => (
            <li
              key={item._id || item.packageName}
              className="flex items-center justify-between gap-3 rounded-lg border border-line bg-subtle/60 px-3 py-2 text-sm"
            >
              <span className="min-w-0 truncate font-medium text-fg">{item.packageName}</span>
              <span className="shrink-0 text-xs text-fg-muted">
                {isExpired(item) ? 'Đã hết hạn' : 'Hết hạn'} {formatDate(item.endDate)}
              </span>
            </li>
          ))}
        </ul>

        {ticketRequired && items.length > 1 && (
          <div role="alert" className="alert-warning px-3 py-2 text-xs">
            Đang bật chế độ bắt buộc ticket dịch vụ. Mỗi lần hủy cần 1 ticket riêng nên vui lòng thao tác từng gói một.
          </div>
        )}

        <div>
          <label htmlFor="cancel-selected-reason" className="label">
            Lý do hủy (không bắt buộc, lưu vào lịch sử dự án)
          </label>
          <input
            id="cancel-selected-reason"
            {...register('reason')}
            placeholder="VD: Khách chuyển sang nhà cung cấp khác"
            className="field"
          />
        </div>

        {error && (
          <div role="alert" className="alert-error">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <button type="button" onClick={onClose} disabled={loading} className="gap-1.5 btn btn-ghost text-sm" title={'Không hủy'}>
            <IconX className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">Không hủy</span>
          </button>
          <button
            type="submit"
            disabled={loading || items.length === 0 || (ticketRequired && items.length > 1)}
            className="btn btn-danger-solid text-sm"
          >
            {loading ? 'Đang xử lý...' : `Xác nhận hủy (${items.length})`}
          </button>
        </div>
      </form>
    </FormModal>
  )
}