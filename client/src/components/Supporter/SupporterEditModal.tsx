import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useVendorStore } from '../../stores/useVendorStore'
import type { Supporter } from '../../types/vendor'
import { supporterSchema } from '../../schemas/forms'
import { FormModal } from '../ui/FormModal'
import type { z } from 'zod'

type SupporterFormValues = z.infer<typeof supporterSchema>

interface Props {
  supporter: Supporter | null
  onClose: () => void
}

interface EditFormProps {
  supporter: Supporter
  onClose: () => void
}

function SupporterEditForm({ supporter, onClose }: EditFormProps) {
  const { updateSupporter, loading } = useVendorStore()
  const { register, handleSubmit } = useForm<SupporterFormValues>({
    resolver: zodResolver(supporterSchema),
    defaultValues: {
      fullName: supporter.fullName,
      phone: supporter.phone,
      email: supporter.email,
      note: supporter.note || '',
    },
  })

  const submitSupporter = async (form: SupporterFormValues) => {
    await updateSupporter(supporter._id, form)
    if (!useVendorStore.getState().error) onClose()
  }

  return (
    <FormModal title="Sửa người hỗ trợ" onClose={onClose} maxWidth="max-w-lg">
      <form onSubmit={handleSubmit(submitSupporter)} className="space-y-3">
        <div>
          <label className="label">Họ tên</label>
          <input
            required
            placeholder="Họ tên người hỗ trợ"
            {...register('fullName')}
            className="field"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Số điện thoại</label>
            <input required placeholder="Số điện thoại" {...register('phone')} className="field" />
          </div>
          <div>
            <label className="label">Email</label>
            <input
              required
              type="email"
              placeholder="Email"
              {...register('email')}
              className="field"
            />
          </div>
        </div>

        <div>
          <label className="label">Ghi chú</label>
          <input
            placeholder="Ghi chú (kỹ thuật, kinh doanh...)"
            {...register('note')}
            className="field"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn btn-ghost text-sm">
            Hủy
          </button>
          <button type="submit" disabled={loading} className="btn btn-primary text-sm">
            {loading ? 'Đang lưu...' : 'Lưu thay đổi'}
          </button>
        </div>
      </form>
    </FormModal>
  )
}

export function SupporterEditModal({ supporter, onClose }: Props) {
  if (!supporter) return null
  return <SupporterEditForm key={supporter._id} supporter={supporter} onClose={onClose} />
}