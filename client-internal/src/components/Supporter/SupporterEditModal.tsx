import { Save as IconSave, X as IconX } from 'lucide-react'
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
  // Backend không cho đổi vai trò khi đang được gán cho nhà cung cấp
  const vendorCount = supporter.vendors?.length ?? 0
  const roleLocked = vendorCount > 0
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SupporterFormValues>({
    resolver: zodResolver(supporterSchema),
    defaultValues: {
      role: supporter.role,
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
          <label className="label">Vai trò</label>
          {roleLocked ? (
            <>
              <input type="hidden" {...register('role')} />
              <input
                disabled
                value={supporter.role === 'pm' ? 'Kĩ thuật' : 'Kinh doanh'}
                className="field"
              />
              <p className="mt-1 text-xs text-fg-muted">
                Đang phụ trách {vendorCount} nhà cung cấp nên không đổi được vai trò.
              </p>
            </>
          ) : (
            <select {...register('role')} className="field">
              <option value="">-- Chọn vai trò --</option>
              <option value="pm">Kĩ thuật</option>
              <option value="sales">Kinh doanh</option>
            </select>
          )}
          {errors.role && <p className="mt-1 text-xs text-danger">{errors.role.message}</p>}
        </div>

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
          <button type="button" onClick={onClose} className="gap-1.5 btn btn-ghost text-sm">
            <IconX className="size-4 shrink-0" aria-hidden />
            <span>Hủy</span>
          </button>
          <button type="submit" disabled={loading} className="gap-1.5 btn btn-primary text-sm" title={loading ? 'Đang lưu...' : 'Lưu thay đổi'}>
            <IconSave className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">{loading ? 'Đang lưu...' : 'Lưu thay đổi'}</span>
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