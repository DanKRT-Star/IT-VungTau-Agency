import { Save as IconSave, X as IconX } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { StaffAccount, UpdateStaffPayload } from '../../types/auth'
import { staffEditSchema } from '../../schemas/forms'
import { FormModal } from '../ui/FormModal'
import type { z } from 'zod'
import { useAuthStore } from '../../stores/useAuthStore'
import { PermissionPicker } from './PermissionPicker'
import { useRolePresets } from './useRolePresets'
import { getGrantablePermissions } from '../../utils/permissions'
import type { PermissionKey } from '../../types/auth'

type StaffEditValues = z.infer<typeof staffEditSchema>

interface Props {
  user: StaffAccount
  loading: boolean
  error: string | null
  onClose: () => void
  onSave: (payload: UpdateStaffPayload) => Promise<boolean>
}

export function StaffEditModal({ user, loading, error, onClose, onSave }: Props) {
  const currentUser = useAuthStore((s) => s.user)
  const { catalog, presets, loading: catalogLoading, error: catalogError, getPresetPermissions } =
    useRolePresets()
  const grantable = useMemo(() => getGrantablePermissions(currentUser), [currentUser])

  // Không tự đổi role / quyền của chính mình (backend cũng chặn)
  const isSelf = currentUser?._id === user._id

  // Tài khoản cũ chưa có danh sách quyền: hiển thị theo mẫu role (backend cũng tạm dùng mẫu này)
  const initialPermissions = useMemo<PermissionKey[]>(
    () => user.permissions ?? getPresetPermissions(user.role),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user.permissions, user.role, catalog]
  )
  const [permissions, setPermissions] = useState<PermissionKey[] | null>(null)
  const currentPermissions = permissions ?? initialPermissions
  const permissionsChanged =
    permissions !== null &&
    (permissions.length !== initialPermissions.length ||
      permissions.some((key) => !initialPermissions.includes(key)))

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<StaffEditValues>({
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
      // Chỉ gửi quyền khi có chỉnh sửa (backend thay thế toàn bộ danh sách)
      ...(permissionsChanged ? { permissions: currentPermissions } : {}),
    })
    if (saved) onClose()
  }

  return (
    <FormModal title="Sửa thông tin nhân sự" onClose={onClose} maxWidth="max-w-2xl">
      <form onSubmit={handleSubmit(submitStaff)} className="space-y-3">
        {error && (
          <div role="alert" className="alert-error py-2 text-xs">
            {error}
          </div>
        )}

        <div>
          <label className="label">Tên hiển thị</label>
          <input required {...register('displayName')} className="field" />
          {errors.displayName && (
            <p className="mt-1 text-xs text-danger">{errors.displayName.message}</p>
          )}
        </div>

        <div>
          <label className="label">Email</label>
          {isSelf ? (
            <>
              <input type="hidden" {...register('email')} />
              <div className="field cursor-not-allowed text-fg-muted">{user.email}</div>
              <p className="mt-1 text-xs text-fg-muted">
                Không thể tự đổi email đăng nhập 2FA tại đây. Vui lòng nhờ quản trị viên khác thực hiện.
              </p>
            </>
          ) : (
            <>
              <input required type="email" {...register('email')} className="field" />
              {errors.email && (
                <p className="mt-1 text-xs text-danger">{errors.email.message}</p>
              )}
              <p className="mt-1 text-xs text-fg-muted">
                Đổi email sẽ thu hồi phiên đăng nhập và mã OTP đang chờ của nhân sự này.
              </p>
            </>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Số điện thoại</label>
            <input type="tel" {...register('phone')} className="field" />
            {errors.phone && (
              <p className="mt-1 text-xs text-danger">{errors.phone.message}</p>
            )}
          </div>
          <div>
            <label className="label">Vai trò</label>
            {isSelf ? (
              // Input bị disabled sẽ không có giá trị trong react-hook-form nên giữ role bằng input ẩn
              <>
                <input type="hidden" {...register('role')} />
                <div className="field cursor-not-allowed text-fg-muted">
                  {presets[user.role]?.label ?? user.role}
                </div>
              </>
            ) : (
              <select {...register('role')} className="field">
                {Object.entries(presets).map(([key, preset]) => (
                  <option key={key} value={key}>
                    {preset.label}
                  </option>
                ))}
                {!(user.role in presets) && <option value={user.role}>{user.role}</option>}
              </select>
            )}
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-sm text-fg-soft">
          <input type="checkbox" {...register('isActive')} className="size-4" />
          Tài khoản đang hoạt động
        </label>

        <section className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <label className="label mb-0!">Quyền của tài khoản</label>
              <p className="text-xs text-fg-muted">
                {isSelf
                  ? 'Bạn không thể tự đổi vai trò hoặc quyền của chính mình.'
                  : 'Đổi vai trò không tự đổi quyền. Bấm "Áp dụng mẫu vai trò" nếu muốn tick lại theo mẫu.'}
              </p>
            </div>
            {catalog && !isSelf && (
              <button
                type="button"
                onClick={() => {
                  const preset = getPresetPermissions(getValues('role'))
                  // Giữ nguyên những quyền mình không được phép cấp / gỡ
                  const locked = currentPermissions.filter(
                    (key) => grantable !== null && !grantable.has(key)
                  )
                  const allowed = grantable === null ? preset : preset.filter((k) => grantable.has(k))
                  setPermissions([...new Set([...locked, ...allowed])])
                }}
                className="text-xs text-success hover:underline"
              >
                Áp dụng mẫu vai trò
              </button>
            )}
          </div>

          {catalogLoading && !catalog && (
            <div className="shimmer h-24 rounded-xl" role="status" aria-label="Đang tải danh mục quyền" />
          )}
          {catalogError && !catalog && (
            <div role="alert" className="alert-error py-2 text-xs">
              {catalogError}
            </div>
          )}
          {catalog && (
            <PermissionPicker
              groups={catalog.groups}
              value={currentPermissions}
              onChange={setPermissions}
              grantable={grantable}
              disabled={isSelf}
            />
          )}
        </section>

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