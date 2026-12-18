import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useAuthStore } from '../../stores/useAuthStore'
import { useStaffStore } from '@/stores/useStaffStore'
import { staffCreateSchema } from '../../schemas/forms'
import { FormModal } from '../ui/FormModal'
import type { z } from 'zod'
import { PermissionPicker } from './PermissionPicker'
import { useRolePresets } from './useRolePresets'
import { getGrantablePermissions } from '../../utils/permissions'
import type { PermissionKey } from '../../types/auth'

type StaffCreateValues = z.infer<typeof staffCreateSchema>

interface Props {
  onCreated?: () => void
  onClose: () => void
}

export function StaffCreateModal({ onCreated, onClose }: Props) {
  const { loading, error, clearError } = useAuthStore()
  const currentUser = useAuthStore((s) => s.user)
  const { createStaffAccount } = useStaffStore()
  const { catalog, presets, loading: catalogLoading, error: catalogError, getPresetPermissions } =
    useRolePresets()

  // Người cấp chỉ cấp được quyền mình có (admin cấp được mọi quyền)
  const grantable = useMemo(() => getGrantablePermissions(currentUser), [currentUser])
  const limitToGrantable = (keys: PermissionKey[]) =>
    grantable === null ? keys : keys.filter((key) => grantable.has(key))

  const defaultRole = 'dev' in presets ? 'dev' : (Object.keys(presets)[0] ?? 'dev')
  const [permissions, setPermissions] = useState<PermissionKey[]>([])
  // Người dùng đã tự chỉnh tick thì không ghi đè khi danh mục tải xong muộn
  const [touched, setTouched] = useState(false)

  // Xóa lỗi cũ còn sót lại mỗi khi mở modal
  useEffect(() => {
    clearError()
  }, [clearError])

  const { register, handleSubmit, getValues } = useForm<StaffCreateValues>({
    resolver: zodResolver(staffCreateSchema),
    defaultValues: {
      username: '',
      email: '',
      displayName: '',
      phone: '',
      password: '',
      role: defaultRole,
    },
  })

  // Danh mục tải xong: tick sẵn theo mẫu của role đang chọn
  useEffect(() => {
    if (!catalog || touched) return
    setPermissions(limitToGrantable(getPresetPermissions(getValues('role'))))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog])

  const applyPreset = (role: string) => {
    setPermissions(limitToGrantable(getPresetPermissions(role)))
    setTouched(false)
  }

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
      // Chưa tải được danh mục thì bỏ trống để backend dùng đúng mẫu của role
      ...(catalog ? { permissions } : {}),
    })
    if (ok) {
      onCreated?.()
      onClose()
    }
  }

  return (
    <FormModal title="Cấp tài khoản nhân viên" onClose={onClose} maxWidth="max-w-2xl">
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
            <select
              {...register('role', { onChange: (e) => applyPreset(e.target.value) })}
              className="field"
            >
              {Object.entries(presets).map(([key, preset]) => (
                <option key={key} value={key}>
                  {preset.label}
                </option>
              ))}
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

        <section className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <label className="label !mb-0">Quyền của tài khoản</label>
              <p className="text-xs text-mist-400">
                Vai trò chỉ là mẫu để tick sẵn. Bạn có thể thêm / bớt quyền trước khi tạo.
              </p>
            </div>
            {catalog && (
              <button
                type="button"
                onClick={() => applyPreset(getValues('role'))}
                className="text-xs text-rev hover:underline"
              >
                Đặt lại theo mẫu vai trò
              </button>
            )}
          </div>

          {catalogLoading && !catalog && (
            <div className="shimmer h-24 rounded-xl" role="status" aria-label="Đang tải danh mục quyền" />
          )}
          {catalogError && !catalog && (
            <div role="alert" className="alert-error py-2 text-xs">
              {catalogError} Tài khoản sẽ được tạo với quyền mặc định của vai trò.
            </div>
          )}
          {catalog && (
            <PermissionPicker
              groups={catalog.groups}
              value={permissions}
              onChange={(next) => {
                setPermissions(next)
                setTouched(true)
              }}
              grantable={grantable}
            />
          )}
        </section>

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