import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useVendorStore } from '../../stores/useVendorStore'
import { supporterSchema } from '../../schemas/forms'
import { FormModal } from '../ui/FormModal'
import type { z } from 'zod'

type SupporterFormValues = z.infer<typeof supporterSchema>

interface Props {
  onClose: () => void
}

export function SupporterCreateModal({ onClose }: Props) {
  const { createSupporter, loading, error } = useVendorStore()
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SupporterFormValues>({
    resolver: zodResolver(supporterSchema),
    defaultValues: {
      role: '' as unknown as SupporterFormValues['role'],
      fullName: '',
      phone: '',
      email: '',
      note: '',
    },
  })

  const submitSupporter = async (form: SupporterFormValues) => {
    await createSupporter({
      ...form,
      email: form.email?.trim() ?? '',
    })
    if (!useVendorStore.getState().error) onClose()
  }

  return (
    <FormModal title="Thêm người hỗ trợ" onClose={onClose}>
      <form onSubmit={handleSubmit(submitSupporter)} className="space-y-3">
        {error && (
          <div role="alert" className="alert-error py-2 text-xs">
            {error}
          </div>
        )}

        <div>
          <label className="label">Vai trò</label>
          <select {...register('role')} className="field">
            <option value="">-- Chọn vai trò --</option>
            <option value="pm">PM</option>
            <option value="sales">Kinh doanh</option>
          </select>
          {errors.role && <p className="mt-1 text-xs text-red-400">{errors.role.message}</p>}
        </div>

        <div>
          <label className="label">Họ tên</label>
          <input
            required
            aria-label="Họ tên người hỗ trợ"
            placeholder="Họ tên người hỗ trợ"
            {...register('fullName')}
            className="field"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Số điện thoại</label>
            <input
              required
              aria-label="Số điện thoại"
              placeholder="Số điện thoại"
              {...register('phone')}
              className="field"
            />
          </div>
          <div>
            <label className="label">Email</label>
            <input
              type="email"
              aria-label="Email"
              placeholder="Email"
              {...register('email')}
              className="field"
            />
          </div>
        </div>

        <div>
          <label className="label">Ghi chú</label>
          <input
            aria-label="Ghi chú"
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
            {loading ? 'Đang lưu...' : 'Thêm người hỗ trợ'}
          </button>
        </div>
      </form>
    </FormModal>
  )
}