import { X as IconX } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useAuthStore } from '../../stores/useAuthStore'
import { useProjectStore } from '../../stores/useProjectStore'
import type { ProjectServiceItem } from '../../types/project'
import type { ServiceTicketPayload, TicketItem } from '../../types/ticket'
import { formatDate, formatVND } from '../../utils/format'
import { getRenewalPreview } from '../../utils/renewalPreview'
import { renewalSchema } from '../../schemas/forms'
import { FormModal } from '../ui/FormModal'
import { ApprovedTicketPicker } from '../Ticket/ApprovedTicketPicker'
import { TicketOverrideControl } from '../Ticket/TicketOverrideControl'
import type { z } from 'zod'

type RenewalFormValues = z.infer<typeof renewalSchema>

interface Props {
  projectId: string
  item: ProjectServiceItem
  onClose: () => void
}

export function RenewItemModal({ projectId, item, onClose }: Props) {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin')
  const { renewServiceItem, loading } = useProjectStore()
  const [ticketId, setTicketId] = useState('')
  const [selectedTicket, setSelectedTicket] = useState<TicketItem | null>(null)
  const [ticketRequired, setTicketRequired] = useState(false)
  const [overrideTicket, setOverrideTicket] = useState(false)
  const [overrideReason, setOverrideReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const { register, handleSubmit, control, setValue } = useForm<RenewalFormValues>({
    resolver: zodResolver(renewalSchema),
    defaultValues: { duration: 1, reason: '' },
  })
  const duration = useWatch({ control, name: 'duration' })
  const lockApprovedFields = Boolean(selectedTicket) && !(isAdmin && overrideTicket)

  const handleSelectTicket = useCallback(
    (ticket: TicketItem | null) => {
      setSelectedTicket(ticket)
      setOverrideTicket(false)
      setOverrideReason('')
      setError(null)
      if (!ticket || !item._id) return
      const payload = (ticket.payload ?? {}) as ServiceTicketPayload
      const matched = (payload.items || []).find((entry) => String(entry.itemId || '') === String(item._id))
      if (matched?.duration) {
        setValue('duration', Math.max(1, Math.min(120, Math.floor(Number(matched.duration)) || 1)), {
          shouldValidate: true,
        })
      }
    },
    [item._id, setValue]
  )

  const unit = item.durationUnit
  const unitText = unit === 'YEAR' ? 'năm' : 'tháng'
  const presets = unit === 'YEAR' ? [1, 2, 3, 5] : [1, 3, 6, 12]

  const preview = useMemo(() => getRenewalPreview(item, duration), [duration, item])

  const submitRenewal = async ({ duration, reason }: RenewalFormValues) => {
    if (!item._id) return
    setError(null)
    if (ticketRequired && !ticketId) {
      setError('Vui lòng chọn ticket gia hạn gói dịch vụ đã được duyệt.')
      return
    }
    if (isAdmin && selectedTicket && overrideTicket && !overrideReason.trim()) {
      setError('Vui lòng nhập lý do ghi đè thông tin đã duyệt trong ticket.')
      return
    }
    const updated = await renewServiceItem(projectId, item._id, {
      duration: Math.max(1, duration),
      reason: reason.trim() || undefined,
      ...(ticketId ? { ticketId } : {}),
      ...(isAdmin && selectedTicket && overrideTicket
        ? { overrideTicket: true, overrideReason: overrideReason.trim() }
        : {}),
    })
    if (updated) {
      onClose()
    } else {
      setError(useProjectStore.getState().error || 'Không thể gia hạn gói này')
    }
  }

  return (
    <FormModal
      title={`Gia hạn: ${item.packageName}`}
      onClose={onClose}
      maxWidth="max-w-lg"
      busy={loading}
    >
      <form onSubmit={handleSubmit(submitRenewal)} className="space-y-4">
        <ApprovedTicketPicker
          type="SERVICE_RENEW"
          projectId={projectId}
          value={ticketId}
          onChange={setTicketId}
          onSelectTicket={handleSelectTicket}
          onRequiredChange={setTicketRequired}
          label="Bước 1: Ticket gia hạn gói dịch vụ đã duyệt"
          helperText="Chọn ticket để tự động điền thời lượng gia hạn."
        />

        {selectedTicket && (
          <TicketOverrideControl
            ticket={selectedTicket}
            isAdmin={isAdmin}
            overrideTicket={overrideTicket}
            overrideReason={overrideReason}
            onToggleOverride={setOverrideTicket}
            onChangeReason={setOverrideReason}
            lockedFieldsNote="gói dịch vụ và thời lượng gia hạn"
          />
        )}

        {item.cancelAtEnd && (
          <div className="alert-warning px-3 py-2 text-xs">
            Gói này đang được báo hủy. Gia hạn sẽ bỏ yêu cầu hủy.
          </div>
        )}

        <div>
          <label htmlFor="renew-duration" className="label">
            Gia hạn thêm bao nhiêu {unitText}?
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="renew-duration"
              type="number"
              min={1}
              max={120}
              step={1}
              disabled={lockApprovedFields}
              {...register('duration', { valueAsNumber: true })}
              className="field w-24 tabular-nums disabled:cursor-not-allowed disabled:text-fg-muted"
            />
            <span className="text-sm text-fg-soft">{unitText}</span>
            <div className="ml-2 flex flex-wrap gap-1.5">
              {presets.map((p) => (
                <button
                  key={p}
                  type="button"
                  disabled={lockApprovedFields}
                  onClick={() => setValue('duration', p, { shouldValidate: true })}
                  aria-pressed={duration === p}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-60 ${
                    duration === p
                      ? 'border-success bg-success text-primary-foreground'
                      : 'border-line text-fg-soft hover:bg-hover hover:text-fg'
                  }`}
                >
                  {p} {unitText}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-1.5 rounded-xl border border-line bg-subtle/60 p-4 text-sm">
          <div className="flex justify-between text-fg-soft">
            <span>Hết hạn hiện tại</span>
            <span className="tabular-nums">{formatDate(preview.currentEnd)}</span>
          </div>
          <div className="flex justify-between font-medium text-fg">
            <span>Hết hạn sau gia hạn</span>
            <span className="text-success tabular-nums">{formatDate(preview.newEnd)}</span>
          </div>
          <div className="mt-2 flex justify-between gap-3 border-t border-line pt-2 text-fg-soft">
            <span>
              Giá bán ({formatVND(preview.sellingPrice)}/{unitText} × {Math.max(1, duration || 1)})
            </span>
            <span className="tabular-nums">{formatVND(preview.selling)}</span>
          </div>
          <div className="flex justify-between text-fg-soft">
            <span>VAT {preview.vatRate}%</span>
            <span className="tabular-nums">{formatVND(preview.vat)}</span>
          </div>
          <div className="flex justify-between border-t border-line pt-2 font-semibold text-fg">
            <span>Cộng thêm vào tổng thu</span>
            <span className="text-success tabular-nums">+ {formatVND(preview.total)}</span>
          </div>
          <div className="flex justify-between font-semibold text-success">
            <span>Lợi nhuận dự kiến cộng thêm</span>
            <span className="tabular-nums">+ {formatVND(preview.profit)}</span>
          </div>
        </div>

        <div>
          <label htmlFor="renew-reason" className="label">
            Ghi chú (không bắt buộc, lưu vào lịch sử dự án)
          </label>
          <input
            id="renew-reason"
            {...register('reason')}
            placeholder="VD: Khách xác nhận gia hạn qua Zalo"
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
          <button type="submit" disabled={loading || !Number.isFinite(duration) || duration < 1} className="btn btn-primary text-sm">
            {loading ? 'Đang tạo hóa đơn...' : 'Xuất hóa đơn gia hạn'}
          </button>
        </div>
      </form>
    </FormModal>
  )
}