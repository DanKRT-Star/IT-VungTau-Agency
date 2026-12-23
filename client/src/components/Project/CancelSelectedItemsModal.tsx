import { X as IconX } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useProjectStore } from '../../stores/useProjectStore'
import type { ProjectServiceItem } from '../../types/project'
import { noteSchema } from '../../schemas/forms'
import { formatDate } from '../../utils/format'
import { isExpired } from '../../utils/serviceItem'
import { FormModal } from '../ui/FormModal'
import type { z } from 'zod'

type NoteFormValues = z.infer<typeof noteSchema>

interface Props {
  projectId: string
  items: ProjectServiceItem[]
  onClose: () => void
  onItemProcessed: (itemId: string) => void
}

export function CancelSelectedItemsModal({ projectId, items, onClose, onItemProcessed }: Props) {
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
            disabled={loading || items.length === 0}
            className="btn btn-danger-solid text-sm"
          >
            {loading ? 'Đang xử lý...' : `Xác nhận hủy (${items.length})`}
          </button>
        </div>
      </form>
    </FormModal>
  )
}