import { X as IconX } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useAuthStore } from '../../stores/useAuthStore'
import { useProjectStore } from '../../stores/useProjectStore'
import type { ProjectServiceItem } from '../../types/project'
import type { TicketItem } from '../../types/ticket'
import { noteSchema } from '../../schemas/forms'
import { formatDate } from '../../utils/format'
import { FormModal } from '../ui/FormModal'
import { ApprovedTicketPicker } from '../Ticket/ApprovedTicketPicker'
import { TicketOverrideControl } from '../Ticket/TicketOverrideControl'
import type { z } from 'zod'

type NoteFormValues = z.infer<typeof noteSchema>

interface Props {
  projectId: string
  item: ProjectServiceItem
  onClose: () => void
}

export function CancelItemModal({ projectId, item, onClose }: Props) {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin')
  const { cancelServiceItem, loading } = useProjectStore()
  const [ticketId, setTicketId] = useState('')
  const [selectedTicket, setSelectedTicket] = useState<TicketItem | null>(null)
  const [ticketRequired, setTicketRequired] = useState(false)
  const [overrideTicket, setOverrideTicket] = useState(false)
  const [overrideReason, setOverrideReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const { register, handleSubmit } = useForm<NoteFormValues>({
    resolver: zodResolver(noteSchema),
    defaultValues: { reason: '' },
  })

  const endDateText = formatDate(item.endDate)

  const handleSelectTicket = useCallback((ticket: TicketItem | null) => {
    setSelectedTicket(ticket)
    setOverrideTicket(false)
    setOverrideReason('')
    setError(null)
  }, [])

  const submitCancellation = async ({ reason }: NoteFormValues) => {
    if (!item._id) return
    setError(null)
    if (ticketRequired && !ticketId) {
      setError('Vui lòng chọn ticket hủy gói dịch vụ đã được duyệt.')
      return
    }
    if (isAdmin && selectedTicket && overrideTicket && !overrideReason.trim()) {
      setError('Vui lòng nhập lý do ghi đè thông tin đã duyệt trong ticket.')
      return
    }
    const updated = await cancelServiceItem(projectId, item._id, {
      reason: reason.trim() || undefined,
      ...(ticketId ? { ticketId } : {}),
      ...(isAdmin && selectedTicket && overrideTicket
        ? { overrideTicket: true, overrideReason: overrideReason.trim() }
        : {}),
    })
    if (updated) {
      onClose()
    } else {
      setError(useProjectStore.getState().error || 'Không thể hủy gói này')
    }
  }

  return (
    <FormModal
      title={`Hủy gói: ${item.packageName}`}
      onClose={onClose}
      maxWidth="max-w-md"
      busy={loading}
    >
      <form onSubmit={handleSubmit(submitCancellation)} className="space-y-4">
        <ApprovedTicketPicker
          type="SERVICE_CANCEL"
          projectId={projectId}
          action="CANCEL"
          value={ticketId}
          onChange={setTicketId}
          onSelectTicket={handleSelectTicket}
          onRequiredChange={setTicketRequired}
          label="Bước 1: Ticket hủy gói dịch vụ đã duyệt"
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
          Gói vẫn hoạt động bình thường đến hết{' '}
          <strong className="font-semibold text-warning-hover">{endDateText}</strong>. Sau ngày đó
          gói tự chuyển sang trạng thái{' '}
          <strong className="font-semibold text-warning-hover">đã hủy</strong> và hệ thống sẽ không
          gửi nhắc gia hạn nữa. Bạn có thể bỏ yêu cầu hủy hoặc gia hạn bất cứ lúc nào trước ngày đó.
        </div>

        <div>
          <label htmlFor="cancel-reason" className="label">
            Lý do hủy (không bắt buộc, lưu vào lịch sử dự án)
          </label>
          <input
            id="cancel-reason"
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

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} disabled={loading} className="gap-1.5 btn btn-ghost text-sm" title={'Không hủy'}>
            <IconX className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">Không hủy</span>
          </button>
          <button type="submit" disabled={loading} className="gap-1.5 btn btn-danger-solid text-sm" title={loading ? 'Đang xử lý...' : 'Xác nhận hủy gói'}>
            <IconX className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">{loading ? 'Đang xử lý...' : 'Xác nhận hủy gói'}</span>
          </button>
        </div>
      </form>
    </FormModal>
  )
}