import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useProjectStore } from '../../stores/useProjectStore'
import type { ProjectServiceItem } from '../../types/project'
import { noteSchema } from '../../schemas/forms'
import { isExpired } from '../../utils/serviceItem'
import type { z } from 'zod'

type NoteFormValues = z.infer<typeof noteSchema>

interface Props {
  projectId: string
  items: ProjectServiceItem[]
  onClose: () => void
  onItemProcessed: (itemId: string) => void
}

export function CancelSelectedItemsModal({
  projectId,
  items,
  onClose,
  onItemProcessed,
}: Props) {
  const { cancelServiceItem, loading } = useProjectStore()
  const [error, setError] = useState<string | null>(null)
  // Gói đã hết hạn được hủy ngay; gói đang chạy chỉ báo hủy, chạy đến hết hạn rồi mới hủy
  const expiredCount = items.filter(isExpired).length
  const allExpired = items.length > 0 && expiredCount === items.length
  const hasExpired = expiredCount > 0
  const { register, handleSubmit } = useForm<NoteFormValues>({
    resolver: zodResolver(noteSchema),
    defaultValues: { reason: '' },
  })

  const submitCancellation = async ({ reason }: NoteFormValues) => {
    setError(null)

    for (const item of items) {
      if (!item._id) continue
      const updated = await cancelServiceItem(projectId, item._id, {
        reason: reason.trim() || undefined,
      })
      if (!updated) {
        setError(useProjectStore.getState().error || `Không thể hủy gói "${item.packageName}"`)
        return
      }
      onItemProcessed(item._id)
    }

    onClose()
  }

  return (
    <div className="modal-backdrop fixed inset-0 z-20 flex items-center justify-center bg-ink-950/70 p-4 backdrop-blur-sm">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancel-selected-items-title"
        className="modal-panel w-full max-w-lg space-y-4 rounded-2xl border border-ink-700 bg-ink-800 p-5 shadow-2xl shadow-black/40"
      >
        <header className="flex items-center justify-between border-b border-ink-700 pb-3">
          <div>
            <h2 id="cancel-selected-items-title" className="font-semibold text-mist-100">
              Xác nhận hủy {items.length} gói
            </h2>
            <p className="mt-1 text-xs text-mist-400">
              {allExpired
                ? 'Các gói đã hết hạn sẽ được hủy ngay.'
                : hasExpired
                  ? 'Gói đang chạy hoạt động đến ngày hết hạn, gói đã hết hạn được hủy ngay.'
                  : 'Các gói vẫn hoạt động bình thường đến ngày hết hạn.'}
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

        <form onSubmit={handleSubmit(submitCancellation)} className="space-y-4">
          <div className="alert-warning px-3 py-2.5 text-xs leading-relaxed">
            {!allExpired && (
              <p>
                Sau ngày hết hạn, các gói đang chạy sẽ tự chuyển sang trạng thái đã hủy và không còn
                được nhắc gia hạn.
              </p>
            )}
            {hasExpired && (
              <p className={allExpired ? '' : 'mt-1.5'}>
                Các gói đã hết hạn chuyển sang đã hủy ngay. Dự án đang tạm dừng do gói hết hạn có
                thể tự kích hoạt lại, hoặc tự chuyển sang đã hủy nếu mọi gói đều bị hủy và dự án
                không có phí làm web.
              </p>
            )}
          </div>

          <ul className="scroll-dark max-h-56 space-y-2 overflow-y-auto pr-1">
            {items.map((item) => (
              <li
                key={item._id || item.packageName}
                className="flex items-center justify-between gap-3 rounded-lg border border-ink-700 bg-ink-900/60 px-3 py-2 text-sm"
              >
                <span className="min-w-0 truncate font-medium text-mist-100">
                  {item.packageName}
                </span>
                <span className="shrink-0 text-xs text-mist-400">
                  {isExpired(item) ? 'Đã hết hạn' : 'Hết hạn'}{' '}
                  {item.endDate ? new Date(item.endDate).toLocaleDateString('vi-VN') : '-'}
                </span>
              </li>
            ))}
          </ul>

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

          <footer className="flex justify-end gap-2 border-t border-ink-700 pt-3">
            <button type="button" onClick={onClose} disabled={loading} className="btn btn-ghost text-sm">
              Không hủy
            </button>
            <button type="submit" disabled={loading || items.length === 0} className="btn btn-danger-solid text-sm">
              {loading ? 'Đang xử lý...' : `Xác nhận hủy (${items.length})`}
            </button>
          </footer>
        </form>
      </section>
    </div>
  )
}