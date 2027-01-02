import { Plus as IconPlus, X as IconX } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, Eye, EyeOff, Shuffle } from 'lucide-react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useAuthStore } from '../../stores/useAuthStore'
import { useStaffStore } from '@/stores/useStaffStore'
import { staffCreateSchema } from '../../schemas/forms'
import { FormModal } from '../ui/FormModal'
import type { z } from 'zod'
import { PermissionPicker } from './PermissionPicker'
import { useRolePresets } from './useRolePresets'
import { getGrantablePermissions } from '../../utils/permissions'
import { generatePassword } from '../../utils/generatePassword'
import type { PermissionKey } from '../../types/auth'

type StaffCreateValues = z.infer<typeof staffCreateSchema>

interface Props {
  onCreated?: () => void
  onClose: () => void
}

export function StaffCreateModal({ onCreated, onClose }: Props) {
  const currentUser = useAuthStore((s) => s.user)
  const { createStaffAccount, saving: loading, error, clearError } = useStaffStore()
  const { catalog, presets, loading: catalogLoading, error: catalogError, getPresetPermissions } =
    useRolePresets()

  // Người cấp chỉ cấp được quyền mình có (admin cấp được mọi quyền)
  const grantable = useMemo(() => getGrantablePermissions(currentUser), [currentUser])
  const limitToGrantable = (keys: PermissionKey[]) =>
    grantable === null ? keys : keys.filter((key) => grantable.has(key))

  const defaultRole = 'dev' in presets ? 'dev' : (Object.keys(presets)[0] ?? 'dev')
  // null = chưa chỉnh tay: danh sách quyền lấy thẳng từ mẫu của role đang chọn (tính lúc render,
  // nên danh mục tải xong muộn vẫn tự cập nhật mà không cần effect). Có giá trị = quyền admin đã tick tay.
  const [permissionOverride, setPermissionOverride] = useState<PermissionKey[] | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const [copied, setCopied] = useState(false)

  // Xóa lỗi cũ còn sót lại mỗi khi mở modal
  useEffect(() => {
    clearError()
  }, [clearError])

  const {
    register,
    handleSubmit,
    getValues,
    setValue,
    control,
    formState: { errors },
  } = useForm<StaffCreateValues>({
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

  const selectedRole = useWatch({ control, name: 'role' })
  const password = useWatch({ control, name: 'password' })
  const permissions = permissionOverride ?? limitToGrantable(getPresetPermissions(selectedRole))

  const fillGeneratedPassword = () => {
    setValue('password', generatePassword(), { shouldValidate: true, shouldDirty: true })
    setShowPassword(true) // phải thấy mật khẩu vừa tạo thì mới đưa lại cho nhân sự được
    setCopied(false)
  }

  const copyPassword = async () => {
    try {
      await navigator.clipboard.writeText(getValues('password'))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Trình duyệt chặn clipboard: vẫn bôi đen sao chép tay được
    }
  }

  // Bỏ các tick thủ công, quay lại đúng mẫu của role đang chọn
  const resetToPreset = () => setPermissionOverride(null)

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
          {errors.displayName && (
            <p className="mt-1 text-xs text-danger">{errors.displayName.message}</p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Tên đăng nhập</label>
            <input
              required
              minLength={3}
              maxLength={50}
              {...register('username', { onChange: () => error && clearError() })}
              placeholder="VD: nva"
              className="field"
            />
            {errors.username && (
              <p className="mt-1 text-xs text-danger">{errors.username.message}</p>
            )}
          </div>
          <div>
            <label className="label">Vai trò</label>
            <select
              {...register('role', { onChange: resetToPreset })}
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
          {errors.email && (
            <p className="mt-1 text-xs text-danger">{errors.email.message}</p>
          )}
        </div>

        <div>
          <label className="label">Số điện thoại</label>
          <input
            type="tel"
            {...register('phone')}
            placeholder="Không bắt buộc"
            className="field"
          />
          {errors.phone && (
            <p className="mt-1 text-xs text-danger">{errors.phone.message}</p>
          )}
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <label className="label mb-0!" htmlFor="create-password">
              Mật khẩu khởi tạo
            </label>
            <button
              type="button"
              onClick={fillGeneratedPassword}
              className="inline-flex items-center gap-1 text-xs text-success hover:underline"
            >
              <Shuffle className="size-3.5" />
              Tạo ngẫu nhiên
            </button>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <input
                id="create-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={8}
                {...register('password')}
                placeholder="Tối thiểu 8 ký tự"
                className="field pr-11"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-fg-muted hover:text-fg-soft"
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
            {password && (
              <button
                type="button"
                onClick={() => void copyPassword()}
                className="btn btn-soft h-10 shrink-0 gap-1.5 px-3 text-xs"
              >
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                {copied ? 'Đã chép' : 'Sao chép'}
              </button>
            )}
          </div>
          {errors.password && (
            <p className="mt-1 text-xs text-danger">{errors.password.message}</p>
          )}
          <p className="mt-1 text-xs text-fg-muted">
            Sao chép mật khẩu trước khi bấm tạo để gửi cho nhân sự; sau khi tạo sẽ không xem lại được.
          </p>
        </div>

        <section className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <label className="label mb-0!">Quyền của tài khoản</label>
              <p className="text-xs text-fg-muted">
                Vai trò chỉ là mẫu để tick sẵn. Bạn có thể thêm / bớt quyền trước khi tạo.
              </p>
            </div>
            {catalog && (
              <button
                type="button"
                onClick={resetToPreset}
                className="text-xs text-success hover:underline"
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
              onChange={setPermissionOverride}
              grantable={grantable}
            />
          )}
        </section>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} disabled={loading} className="gap-1.5 btn btn-ghost text-sm">
            <IconX className="size-4 shrink-0" aria-hidden />
            <span>Hủy</span>
          </button>
          <button type="submit" disabled={loading} className="gap-1.5 btn btn-primary text-sm" title={loading ? 'Đang tạo...' : 'Tạo tài khoản'}>
            <IconPlus className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">{loading ? 'Đang tạo...' : 'Tạo tài khoản'}</span>
          </button>
        </div>
      </form>
    </FormModal>
  )
}