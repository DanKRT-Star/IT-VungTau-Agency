import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { StaffAccount, UpdateStaffPayload } from '../../types/auth'
import { staffEditSchema } from '../../schemas/forms'
import { FormModal } from '../ui/FormModal'
import type { z } from 'zod'

type StaffEditValues = z.infer<typeof staffEditSchema>

interface Props {
  user: StaffAccount
  loading: boolean
  error: string | null
  onClose: () => void
  onSave: (payload: UpdateStaffPayload) => Promise<boolean>
}

export function StaffEditModal({ user, loading, error, onClose, onSave }: Props) {
  const { register, handleSubmit } = useForm<StaffEditValues>({
    resolver: zodResolver(staffEditSchema),
    defaultValues: {
      displayName: user.displayName,
      email: user.email,
      phone: user.phone,
      role: user.role,
      isActive: user.isActive,
    },
  })

  const submitStaff = async ({ displayName, email, phone, role, isActive }: StaffEditValues) => {
    const saved = await onSave({
      displayName: displayName.trim(),
      email: email.trim(),
      phone: phone.trim() || null,
      role,
      isActive,
    })
    if (saved) onClose()
  }

  return (
    <FormModal title="Sửa thông tin nhân sự" onClose={onClose}>
      <form onSubmit={handleSubmit(submitStaff)} className="space-y-3">
        {error && (
          <div role="alert" className="alert-error py-2 text-xs">
            {error}
          </div>
        )}

        <div>
          <label className="label">Tên hiển thị</label>
          <input required {...register('displayName')} className="field" />
        </div>

        <div>
          <label className="label">Email</label>
          <input required type="email" {...register('email')} className="field" />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Số điện thoại</label>
            <input type="tel" {...register('phone')} className="field" />
          </div>
          <div>
            <label className="label">Vai trò</label>
            <select {...register('role')} className="field">
              <option value="pm">Project Manager (PM)</option>
              <option value="dev">Developer (Dev)</option>
              <option value="sales">Kinh doanh (Sales)</option>
            </select>
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-sm text-mist-300">
          <input type="checkbox" {...register('isActive')} className="size-4 accent-rev" />
          Tài khoản đang hoạt động
        </label>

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