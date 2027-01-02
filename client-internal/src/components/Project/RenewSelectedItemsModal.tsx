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
import { selectedRenewalSchema } from '../../schemas/forms'
import { FormModal } from '../ui/FormModal'
import { ApprovedTicketPicker } from '../Ticket/ApprovedTicketPicker'
import { TicketOverrideControl } from '../Ticket/TicketOverrideControl'
import type { z } from 'zod'

type SelectedRenewalValues = z.infer<typeof selectedRenewalSchema>

interface Props {
  projectId: string
  items: ProjectServiceItem[]
  initialTicketId?: string
  onApplyTicketItemIds?: (itemIds: string[]) => void
  onClose: () => void
  onItemProcessed: (itemId: string) => void
}

export function RenewSelectedItemsModal({
  projectId,
  items,
  initialTicketId,
  onApplyTicketItemIds,
  onClose,
  onItemProcessed,
}: Props) {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin')
  const { renewServiceItems, loading } = useProjectStore()
  const [ticketId, setTicketId] = useState(initialTicketId ?? '')
  const [selectedTicket, setSelectedTicket] = useState<TicketItem | null>(null)
  const [ticketRequired, setTicketRequired] = useState(false)
  const [overrideTicket, setOverrideTicket] = useState(false)
  const [overrideReason, setOverrideReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const { register, handleSubmit, control, setValue } = useForm<SelectedRenewalValues>({
    resolver: zodResolver(selectedRenewalSchema),
    defaultValues: {
      durations: items.reduce<Record<string, number>>((result, item) => {
        if (item._id) result[item._id] = 1
        return result
      }, {}),
      reason: '',
    },
  })
  const durations = useWatch({ control, name: 'durations' })

  const lockApprovedFields = Boolean(selectedTicket) && !(isAdmin && overrideTicket)

  const handleSelectTicket = useCallback(
    (ticket: TicketItem | null) => {
      setSelectedTicket(ticket)
      setOverrideTicket(false)
      setOverrideReason('')
      setError(null)
      if (!ticket) return
      const payload = (ticket.payload ?? {}) as ServiceTicketPayload
      const ticketItems = payload.items || []
      const nextIds = ticketItems
        .map((entry) => String(entry.itemId || ''))
        .filter(Boolean)
      if (nextIds.length > 0 && onApplyTicketItemIds) {
        onApplyTicketItemIds(nextIds)
      }
      for (const entry of ticketItems) {
        if (entry.itemId && entry.duration) {
          setValue(
            `durations.${entry.itemId}`,
            Math.max(1, Math.min(120, Math.floor(Number(entry.duration)) || 1)),
            { shouldValidate: true }
          )
        }
      }
    },
    [onApplyTicketItemIds, setValue]
  )

  const previews = useMemo(
    () =>
      items.reduce<Record<string, ReturnType<typeof getRenewalPreview>>>((result, item) => {
        if (item._id) result[item._id] = getRenewalPreview(item, durations[item._id] ?? 1)
        return result
      }, {}),
    [durations, items]
  )

  const canSubmit =
    items.length > 0 &&
    items.every((item) => {
      if (!item._id) return false
      const duration = durations[item._id] ?? 1
      return Number.isInteger(duration) && duration >= 1 && duration <= 120
    })
  const renewalTotal = Object.values(previews).reduce((sum, preview) => sum + preview.total, 0)

  const submitRenewals = async ({ durations, reason }: SelectedRenewalValues) => {
    setError(null)
    if (ticketRequired && !ticketId) {
      setError('Vui lòng chọn ticket gia hạn gói dịch vụ đã được duyệt.')
      return
    }
    if (isAdmin && selectedTicket && overrideTicket && !overrideReason.trim()) {
      setError('Vui lòng nhập lý do ghi đè thông tin đã duyệt trong ticket.')
      return
    }

    const updated = await renewServiceItems(projectId, {
      items: items.flatMap((item) =>
        item._id ? [{ itemId: item._id, duration: durations[item._id] ?? 1 }] : []
      ),
      reason: reason.trim() || undefined,
      ...(ticketId ? { ticketId } : {}),
      ...(isAdmin && selectedTicket && overrideTicket
        ? { overrideTicket: true, overrideReason: overrideReason.trim() }
        : {}),
    })
    if (!updated) {
      setError(useProjectStore.getState().error || 'Không thể gia hạn các gói đã chọn')
      return
    }

    for (const item of items) {
      if (item._id) onItemProcessed(item._id)
    }
    onClose()
  }

  return (
    <FormModal
      title={`Gia hạn ${items.length} gói đã chọn`}
      description="Chọn thời lượng riêng cho từng gói. Hệ thống sẽ xuất chung một hóa đơn chờ thanh toán; gói chỉ được gia hạn sau khi hóa đơn được thanh toán."
      onClose={onClose}
      maxWidth="max-w-3xl"
      busy={loading}
    >
      <form onSubmit={handleSubmit(submitRenewals)} className="space-y-4">
        <ApprovedTicketPicker
          type="SERVICE_RENEW"
          projectId={projectId}
          initialTicketId={initialTicketId}
          value={ticketId}
          onChange={setTicketId}
          onSelectTicket={handleSelectTicket}
          onRequiredChange={setTicketRequired}
          label="Bước 1: Ticket gia hạn gói dịch vụ đã duyệt"
          helperText="Chọn ticket để tự động điền đúng gói và thời lượng gia hạn."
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

        <div className="space-y-3">
          {items.map((item) => {
            if (!item._id) return null
            const unitText = item.durationUnit === 'YEAR' ? 'năm' : 'tháng'
            const presets = item.durationUnit === 'YEAR' ? [1, 2, 3, 5] : [1, 3, 6, 12]
            const duration = durations[item._id] ?? 1
            const preview = previews[item._id]
            const id = `renew-selected-duration-${item._id}`

            return (
              <article
                key={item._id}
                className="space-y-3 rounded-xl border border-line bg-subtle/60 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-medium text-fg">{item.packageName}</h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <label htmlFor={id} className="text-xs text-fg-soft">
                      Gia hạn thêm
                    </label>
                    <input
                      id={id}
                      type="number"
                      min={1}
                      max={120}
                      step={1}
                      disabled={lockApprovedFields}
                      {...register(`durations.${item._id}`, { valueAsNumber: true })}
                      className="field w-20 tabular-nums disabled:cursor-not-allowed disabled:text-fg-muted"
                    />
                    <span className="text-sm text-fg-soft">{unitText}</span>
                    <div className="flex gap-1">
                      {presets.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={lockApprovedFields}
                          aria-pressed={duration === preset}
                          onClick={() =>
                            setValue(`durations.${item._id}`, preset, { shouldValidate: true })
                          }
                          className={`rounded-lg border px-2 py-1 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                            duration === preset
                              ? 'border-success bg-success text-primary-foreground'
                              : 'border-line text-fg-soft hover:bg-hover'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {item.cancelAtEnd && (
                  <div className="alert-warning px-3 py-2 text-xs">
                    Gói đang được báo hủy. Gia hạn sẽ bỏ yêu cầu hủy.
                  </div>
                )}

                <div className="grid gap-x-6 gap-y-1.5 border-t border-line pt-3 text-xs sm:grid-cols-2">
                  <div className="flex justify-between gap-3 text-fg-muted">
                    <span>Hết hạn hiện tại</span>
                    <span className="text-fg-soft tabular-nums">{formatDate(preview.currentEnd)}</span>
                  </div>
                  <div className="flex justify-between gap-3 text-fg-soft">
                    <span>Hết hạn sau gia hạn</span>
                    <span className="font-medium text-success tabular-nums">
                      {formatDate(preview.newEnd)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 text-fg-muted">
                    <span>Giá bán + VAT</span>
                    <span className="text-fg-soft tabular-nums">{formatVND(preview.total)}</span>
                  </div>
                  <div className="flex justify-between gap-3 text-fg-muted">
                    <span>Lợi nhuận dự kiến</span>
                    <span className="text-success tabular-nums">{formatVND(preview.profit)}</span>
                  </div>
                </div>
              </article>
            )
          })}
        </div>

        <div>
          <label htmlFor="renew-selected-reason" className="label">
            Ghi chú chung (không bắt buộc, lưu vào lịch sử dự án)
          </label>
          <input
            id="renew-selected-reason"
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

        {/* Thanh hành động dính đáy vùng cuộn của modal để luôn thấy tổng tiền và nút xác nhận */}
        <footer className="sticky -bottom-px flex items-center justify-end gap-2 border-t border-line bg-surface pt-3">
          <div className="mr-auto text-sm text-fg-soft">
            Tổng hóa đơn: <strong className="text-success tabular-nums">{formatVND(renewalTotal)}</strong>
          </div>
          <button type="button" onClick={onClose} disabled={loading} className="gap-1.5 btn btn-ghost text-sm">
            <IconX className="size-4 shrink-0" aria-hidden />
            <span>Hủy</span>
          </button>
          <button type="submit" disabled={loading || !canSubmit} className="btn btn-primary text-sm">
            {loading ? 'Đang tạo hóa đơn...' : `Xuất hóa đơn gia hạn (${items.length})`}
          </button>
        </footer>
      </form>
    </FormModal>
  )
}
