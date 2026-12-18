import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useAuthStore } from '../../stores/useAuthStore'
import { useStaffStore } from '@/stores/useStaffStore'
import { staffCreateSchema } from '../../schemas/forms'
import { FormModal } from '../ui/FormModal'
import type { z } from 'zod'

type StaffCreateValues = z.infer<typeof staffCreateSchema>

interface Props {
  onCreated?: () => void
  onClose: () => void
}

export function StaffCreateModal({ onCreated, onClose }: Props) {
  const { loading, error, clearError } = useAuthStore()
  const { createStaffAccount } = useStaffStore()

  // Xóa lỗi cũ còn sót lại mỗi khi mở modal
  useEffect(() => {
    clearError()
  }, [clearError])

  const { register, handleSubmit } = useForm<StaffCreateValues>({
    resolver: zodResolver(staffCreateSchema),
    defaultValues: {
      username: '',
      email: '',
      displayName: '',
      phone: '',
      password: '',
      role: 'dev',
    },
  })

  const submitStaff = async ({
    username,
    email,
    displayName,
    phone,
    password,
    role,
  }: StaffCreateValues) => {
    const ok = await createStaffAccount({
      username: username.trim(),
      email: email.trim(),
      displayName: displayName.trim(),
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      password,
      role,
    })
    if (ok) {
      onCreated?.()
      onClose()
    }
  }

  return (
    <FormModal title="Cấp tài khoản nhân viên" onClose={onClose}>
      <form onSubmit={handleSubmit(submitStaff)} className="space-y-3">
        {error && (
          <div role="alert" className="alert-error py-2 text-xs">
            {error}
          </div>
        )}

        <div>
          <label className="label">Tên hiển thị</label>
          <input
            required
            {...register('displayName')}
            placeholder="VD: Nguyễn Văn A"
            className="field"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Tên đăng nhập</label>
            <input
              required
              {...register('username', { onChange: () => error && clearError() })}
              placeholder="VD: nva"
              className="field"
            />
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

        <div>
          <label className="label">Email nội bộ</label>
          <input
            type="email"
            required
            {...register('email')}
            placeholder="nva@company.local"
            className="field"
          />
        </div>

        <div>
          <label className="label">Số điện thoại</label>
          <input
            type="tel"
            {...register('phone')}
            placeholder="Không bắt buộc"
            className="field"
          />
        </div>

        <div>
          <label className="label">Mật khẩu khởi tạo</label>
          <input
            type="password"
            required
            minLength={8}
            {...register('password')}
            placeholder="Tối thiểu 8 ký tự"
            className="field"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn btn-ghost text-sm">
            Hủy
          </button>
          <button type="submit" disabled={loading} className="btn btn-primary text-sm">
            {loading ? 'Đang tạo...' : 'Tạo tài khoản'}
          </button>
        </div>
      </form>
    </FormModal>
  )
}