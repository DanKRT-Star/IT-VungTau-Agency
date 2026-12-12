import { useMemo, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useProjectStore } from '../../stores/useProjectStore'
import type { ProjectServiceItem } from '../../types/project'
import { getRenewalPreview } from '../../utils/renewalPreview'
import { renewalSchema } from '../../schemas/forms'
import type { z } from 'zod'

type RenewalFormValues = z.infer<typeof renewalSchema>

interface Props {
  projectId: string
  item: ProjectServiceItem
  onClose: () => void
}

const formatVND = (val = 0) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val)

const formatDate = (d: Date) => d.toLocaleDateString('vi-VN')

export function RenewItemModal({ projectId, item, onClose }: Props) {
  const { renewServiceItem, loading } = useProjectStore()
  const [error, setError] = useState<string | null>(null)
  const { register, handleSubmit, control, setValue } = useForm<RenewalFormValues>({
    resolver: zodResolver(renewalSchema),
    defaultValues: { duration: 1, reason: '' },
  })
  const duration = useWatch({ control, name: 'duration' })

  const unit = item.durationUnit
  const unitText = unit === 'YEAR' ? 'năm' : 'tháng'
  const presets = unit === 'YEAR' ? [1, 2, 3, 5] : [1, 3, 6, 12]

  const preview = useMemo(() => getRenewalPreview(item, duration), [duration, item])

  const submitRenewal = async ({ duration, reason }: RenewalFormValues) => {
    if (!item._id) return
    setError(null)
    const updated = await renewServiceItem(projectId, item._id, {
      duration: Math.max(1, duration),
      reason: reason.trim() || undefined,
    })
    if (updated) {
      onClose()
    } else {
      setError(useProjectStore.getState().error || 'Không thể gia hạn gói này')
    }
  }

  return (
    <div className="modal-backdrop fixed inset-0 z-20 flex items-center justify-center bg-ink-950/70 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="renew-item-title"
        className="modal-panel w-full max-w-lg space-y-4 rounded-2xl border border-ink-700 bg-ink-800 p-5 shadow-2xl shadow-black/40"
      >
        <div className="flex items-center justify-between border-b border-ink-700 pb-3">
          <h3 id="renew-item-title" className="font-semibold text-mist-100">
            Gia hạn: {item.packageName}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-sm text-mist-400 transition-colors hover:text-mist-100"
          >
            Đóng
          </button>
        </div>

        <form onSubmit={handleSubmit(submitRenewal)} className="space-y-4">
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
                {...register('duration', { valueAsNumber: true })}
                className="field w-24 tabular-nums"
              />
              <span className="text-sm text-mist-300">{unitText}</span>
              <div className="ml-2 flex flex-wrap gap-1.5">
                {presets.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setValue('duration', p, { shouldValidate: true })}
                    aria-pressed={duration === p}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors duration-200 ${
                      duration === p
                        ? 'border-rev bg-rev text-primary-foreground'
                        : 'border-ink-700 text-mist-300 hover:bg-ink-700 hover:text-mist-100'
                    }`}
                  >
                    {p} {unitText}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-1.5 rounded-xl border border-ink-700 bg-ink-900/60 p-4 text-sm">
            <div className="flex justify-between text-mist-300">
              <span>Hết hạn hiện tại</span>
              <span className="tabular-nums">{formatDate(preview.currentEnd)}</span>
            </div>
            <div className="flex justify-between font-medium text-mist-100">
              <span>Hết hạn sau gia hạn</span>
              <span className="text-rev tabular-nums">{formatDate(preview.newEnd)}</span>
            </div>
            <div className="mt-2 flex justify-between gap-3 border-t border-ink-700 pt-2 text-mist-300">
              <span>
                Giá bán ({formatVND(item.sellingPrice)}/{unitText} × {Math.max(1, duration || 1)})
              </span>
              <span className="tabular-nums">{formatVND(preview.selling)}</span>
            </div>
            <div className="flex justify-between text-mist-300">
              <span>VAT {item.vatRate || 0}%</span>
              <span className="tabular-nums">{formatVND(preview.vat)}</span>
            </div>
            <div className="flex justify-between border-t border-ink-700 pt-2 font-semibold text-mist-100">
              <span>Cộng thêm vào tổng thu</span>
              <span className="text-rev tabular-nums">+ {formatVND(preview.total)}</span>
            </div>
            <div className="flex justify-between font-semibold text-profit">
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
            <button type="button" onClick={onClose} className="btn btn-ghost text-sm">
              Hủy
            </button>
            <button type="submit" disabled={loading || duration < 1} className="btn btn-primary text-sm">
              {loading ? 'Đang gia hạn...' : 'Xác nhận gia hạn'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}