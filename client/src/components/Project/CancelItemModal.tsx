import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useProjectStore } from '../../stores/useProjectStore'
import type { ProjectServiceItem } from '../../types/project'
import { noteSchema } from '../../schemas/forms'
import { formatDate } from '../../utils/format'
import { FormModal } from '../ui/FormModal'
import type { z } from 'zod'

type NoteFormValues = z.infer<typeof noteSchema>

interface Props {
  projectId: string
  item: ProjectServiceItem
  onClose: () => void
}

export function CancelItemModal({ projectId, item, onClose }: Props) {
  const { cancelServiceItem, loading } = useProjectStore()
  const [error, setError] = useState<string | null>(null)
  const { register, handleSubmit } = useForm<NoteFormValues>({
    resolver: zodResolver(noteSchema),
    defaultValues: { reason: '' },
  })

  const endDateText = formatDate(item.endDate)

  const submitCancellation = async ({ reason }: NoteFormValues) => {
    if (!item._id) return
    setError(null)
    const updated = await cancelServiceItem(projectId, item._id, {
      reason: reason.trim() || undefined,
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
        <div className="alert-warning px-3 py-2.5 text-xs leading-relaxed">
          Gói vẫn hoạt động bình thường đến hết{' '}
          <strong className="font-semibold text-warning-emphasis">{endDateText}</strong>. Sau ngày đó
          gói tự chuyển sang trạng thái{' '}
          <strong className="font-semibold text-warning-emphasis">đã hủy</strong> và hệ thống sẽ không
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
          <button type="button" onClick={onClose} disabled={loading} className="btn btn-ghost text-sm">
            Không hủy
          </button>
          <button type="submit" disabled={loading} className="btn btn-danger-solid text-sm">
            {loading ? 'Đang xử lý...' : 'Xác nhận hủy gói'}
          </button>
        </div>
      </form>
    </FormModal>
  )
}