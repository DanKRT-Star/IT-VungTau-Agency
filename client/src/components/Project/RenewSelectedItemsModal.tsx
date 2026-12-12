import { useMemo, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useProjectStore } from '../../stores/useProjectStore'
import type { ProjectServiceItem } from '../../types/project'
import { getRenewalPreview } from '../../utils/renewalPreview'
import { selectedRenewalSchema } from '../../schemas/forms'
import type { z } from 'zod'

type SelectedRenewalValues = z.infer<typeof selectedRenewalSchema>

interface Props {
  projectId: string
  items: ProjectServiceItem[]
  onClose: () => void
  onItemProcessed: (itemId: string) => void
}

const formatVND = (value = 0) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value)

const formatDate = (date: Date) => date.toLocaleDateString('vi-VN')

export function RenewSelectedItemsModal({
  projectId,
  items,
  onClose,
  onItemProcessed,
}: Props) {
  const { renewServiceItems, loading } = useProjectStore()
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
      const duration = durations[item._id]
      return Number.isInteger(duration) && duration >= 1 && duration <= 120
    })
  const renewalTotal = Object.values(previews).reduce((sum, preview) => sum + preview.total, 0)

  const submitRenewals = async ({ durations, reason }: SelectedRenewalValues) => {
    setError(null)

    const updated = await renewServiceItems(projectId, {
      items: items.flatMap((item) =>
        item._id ? [{ itemId: item._id, duration: durations[item._id] }] : []
      ),
      reason: reason.trim() || undefined,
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
    <div className="modal-backdrop fixed inset-0 z-20 flex items-center justify-center bg-ink-950/70 p-4 backdrop-blur-sm">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="renew-selected-items-title"
        className="modal-panel flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl border border-ink-700 bg-ink-800 p-5 shadow-2xl shadow-black/40"
      >
        <header className="mb-4 flex items-center justify-between border-b border-ink-700 pb-3">
          <div>
            <h2 id="renew-selected-items-title" className="font-semibold text-mist-100">
              Gia hạn {items.length} gói đã chọn
            </h2>
            <p className="mt-1 text-xs text-mist-400">
              Chọn thời lượng riêng cho từng gói. Các gói sẽ được thanh toán chung trên một hóa đơn.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="text-sm text-mist-400 transition-colors hover:text-mist-100 disabled:opacity-50"
          >
            Đóng
          </button>
        </header>

        <form onSubmit={handleSubmit(submitRenewals)} className="flex min-h-0 flex-col gap-4">
          <div className="scroll-dark max-h-[55vh] space-y-3 overflow-y-auto pr-1">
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
                  className="space-y-3 rounded-xl border border-ink-700 bg-ink-900/60 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="font-medium text-mist-100">{item.packageName}</h3>
                    <div className="flex flex-wrap items-center gap-2">
                      <label htmlFor={id} className="text-xs text-mist-300">
                        Gia hạn thêm
                      </label>
                      <input
                        id={id}
                        type="number"
                        min={1}
                        max={120}
                        step={1}
                        {...register(`durations.${item._id}`, { valueAsNumber: true })}
                        className="field w-20 tabular-nums"
                      />
                      <span className="text-sm text-mist-300">{unitText}</span>
                      <div className="flex gap-1">
                        {presets.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            aria-pressed={duration === preset}
                            onClick={() =>
                              setValue(`durations.${item._id}`, preset, { shouldValidate: true })
                            }
                            className={`rounded-lg border px-2 py-1 text-xs transition-colors ${
                              duration === preset
                                ? 'border-rev bg-rev text-primary-foreground'
                                : 'border-ink-700 text-mist-300 hover:bg-ink-700'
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

                  <div className="grid gap-x-6 gap-y-1.5 border-t border-ink-700 pt-3 text-xs sm:grid-cols-2">
                    <div className="flex justify-between gap-3 text-mist-400">
                      <span>Hết hạn hiện tại</span>
                      <span className="text-mist-300 tabular-nums">
                        {formatDate(preview.currentEnd)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3 text-mist-300">
                      <span>Hết hạn sau gia hạn</span>
                      <span className="font-medium text-rev tabular-nums">
                        {formatDate(preview.newEnd)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3 text-mist-400">
                      <span>Giá bán + VAT</span>
                      <span className="text-mist-300 tabular-nums">
                        {formatVND(preview.total)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3 text-mist-400">
                      <span>Lợi nhuận dự kiến</span>
                      <span className="text-profit tabular-nums">
                        {formatVND(preview.profit)}
                      </span>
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

          <footer className="flex justify-end gap-2 border-t border-ink-700 pt-3">
            <div className="mr-auto self-center text-sm text-mist-300">
              Tổng hóa đơn: <strong className="text-rev">{formatVND(renewalTotal)}</strong>
            </div>
            <button type="button" onClick={onClose} disabled={loading} className="btn btn-ghost text-sm">
              Hủy
            </button>
            <button type="submit" disabled={loading || !canSubmit} className="btn btn-primary text-sm">
              {loading ? 'Đang gia hạn...' : `Xác nhận gia hạn (${items.length})`}
            </button>
          </footer>
        </form>
      </section>
    </div>
  )
}
