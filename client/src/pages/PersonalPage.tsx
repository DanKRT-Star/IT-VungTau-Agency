import { KeyRound as IconKeyRound } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Reveal } from '../components/Animation/Reveal'
import { StaffKpiSection } from '../components/Staff/StaffKpiSection'
import { passwordSchema, type PasswordFormValues } from '../schemas/forms'
import { useAuthStore } from '../stores/useAuthStore'
import { useStaffStore } from '../stores/useStaffStore'
import { getKpiRange, type KpiPreset } from '../utils/staffKpi'
import { hasPermission, PERM } from '../utils/permissions'
import { getRoleLabel } from '../utils/roleLabel'

function InfoItem({ label, value }: { label: string; value?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="mt-0.5 wrap-break-word text-sm font-medium text-fg">{value || '-'}</dd>
    </div>
  )
}

export function PersonalPage() {
  const user = useAuthStore((s) => s.user)
  const refreshProfile = useAuthStore((s) => s.refreshProfile)
  const changePassword = useAuthStore((s) => s.changePassword)

  // KPI của chính mình: chỉ tài khoản có quyền kpi.view_own (đặc tính, admin không tự có)
  const hasOwnKpi = hasPermission(user, PERM.kpiViewOwn)
  const myKpi = useStaffStore((s) => s.myKpi)
  const myKpiLoading = useStaffStore((s) => s.myKpiLoading)
  const myKpiError = useStaffStore((s) => s.myKpiError)
  const exportingKpi = useStaffStore((s) => s.exportingKpi)
  const fetchMyKpi = useStaffStore((s) => s.fetchMyKpi)
  const exportKpiReport = useStaffStore((s) => s.exportKpiReport)
  const [kpiPreset, setKpiPreset] = useState<KpiPreset>('thisMonth')
  const [kpiCustomFrom, setKpiCustomFrom] = useState('')
  const [kpiCustomTo, setKpiCustomTo] = useState('')
  const kpiRange = useMemo(
    () => getKpiRange(kpiPreset, kpiCustomFrom, kpiCustomTo),
    [kpiPreset, kpiCustomFrom, kpiCustomTo]
  )
  const kpiFrom = kpiRange.from
  const kpiTo = kpiRange.to

  useEffect(() => {
    if (!hasOwnKpi || !kpiFrom || !kpiTo) return
    void fetchMyKpi(kpiFrom, kpiTo)
  }, [fetchMyKpi, hasOwnKpi, kpiFrom, kpiTo])

  const [showPasswords, setShowPasswords] = useState(false)
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PasswordFormValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  })

  // Hiện ngay thông tin đã lưu trong store, đồng thời lấy bản mới nhất từ server (getMe)
  useEffect(() => {
    void refreshProfile()
  }, [refreshProfile])

  const onSubmit = async (values: PasswordFormValues) => {
    const ok = await changePassword({
      currentPassword: values.currentPassword,
      newPassword: values.newPassword,
    })
    if (ok) reset()
  }

  const name = user?.displayName || user?.username || ''
  const passwordType = showPasswords ? 'text' : 'password'

  return (
    <div className="min-w-0 space-y-5">
      <Reveal>
        <div className="surface p-5">
          <h1 className="text-lg font-semibold tracking-tight text-fg">Thông tin cá nhân</h1>

          {!user ? (
            <p className="mt-4 text-sm text-fg-muted">Đang tải...</p>
          ) : (
            <div className="mt-4 flex flex-wrap items-start gap-5">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-success-hover text-2xl font-semibold text-on-solid">
                {name.charAt(0).toUpperCase() || '?'}
              </div>

              <dl className="grid min-w-0 flex-1 grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <InfoItem label="Họ và tên" value={user.displayName} />
                <InfoItem label="Tên đăng nhập" value={user.username} />
                <InfoItem label="Email" value={user.email} />
                <InfoItem label="Số điện thoại" value={user.phone} />
                <InfoItem label="Vai trò" value={getRoleLabel(user.role)} />
                <InfoItem
                  label="Ngày tạo tài khoản"
                  value={
                    user.createdAt ? new Date(user.createdAt).toLocaleDateString('vi-VN') : undefined
                  }
                />
              </dl>
            </div>
          )}
        </div>
      </Reveal>

      {hasOwnKpi && (
        <Reveal delay={40}>
          <StaffKpiSection
            title="KPI của tôi"
            kpi={myKpi && myKpi.user._id === user?._id ? myKpi : null}
            loading={myKpiLoading}
            error={myKpiError}
            preset={kpiPreset}
            onPresetChange={setKpiPreset}
            customFrom={kpiCustomFrom}
            customTo={kpiCustomTo}
            onCustomFromChange={setKpiCustomFrom}
            onCustomToChange={setKpiCustomTo}
            rangeError={kpiRange.error}
            onExport={
              kpiFrom && kpiTo ? () => void exportKpiReport({ type: 'me' }, kpiFrom, kpiTo) : undefined
            }
            exporting={exportingKpi}
          />
        </Reveal>
      )}

      <Reveal delay={80}>
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="surface space-y-4 p-5">
          <div>
            <h2 className="text-base font-semibold text-fg">Đổi mật khẩu</h2>
            <p className="mt-1 text-sm text-fg-muted">
              Sau khi đổi, các thiết bị khác đang đăng nhập tài khoản này sẽ bị đăng xuất.
            </p>
          </div>

          <div className="grid gap-4 sm:max-w-md">
            <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
              Mật khẩu hiện tại
              <input
                type={passwordType}
                autoComplete="current-password"
                className="field h-10"
                {...register('currentPassword')}
              />
              {errors.currentPassword && (
                <span className="text-xs text-danger">{errors.currentPassword.message}</span>
              )}
            </label>

            <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
              Mật khẩu mới
              <input
                type={passwordType}
                autoComplete="new-password"
                className="field h-10"
                {...register('newPassword')}
              />
              {errors.newPassword && (
                <span className="text-xs text-danger">{errors.newPassword.message}</span>
              )}
            </label>

            <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
              Nhập lại mật khẩu mới
              <input
                type={passwordType}
                autoComplete="new-password"
                className="field h-10"
                {...register('confirmPassword')}
              />
              {errors.confirmPassword && (
                <span className="text-xs text-danger">{errors.confirmPassword.message}</span>
              )}
            </label>

            <label className="flex items-center gap-2 text-xs text-fg-soft">
              <input
                type="checkbox"
                checked={showPasswords}
                onChange={(e) => setShowPasswords(e.target.checked)}
              />
              Hiện mật khẩu
            </label>
          </div>

          <div>
            <button type="submit" disabled={isSubmitting} className="gap-1.5 btn btn-primary" title={isSubmitting ? 'Đang đổi...' : 'Đổi mật khẩu'}>
              <IconKeyRound className="size-4 shrink-0" aria-hidden />
              <span className="max-sm:sr-only">{isSubmitting ? 'Đang đổi...' : 'Đổi mật khẩu'}</span>
            </button>
          </div>
        </form>
      </Reveal>
    </div>
  )
}