import {
  CalendarDays,
  KeyRound as IconKeyRound,
  Mail,
  Phone,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Reveal } from '../components/Animation/Reveal'
import { ThemeSettingsCard } from '../components/Settings/ThemeSettingsCard'
import { StaffKpiSection } from '../components/Staff/StaffKpiSection'
import { Badge } from '../components/ui/Badge'
import { InfoCard } from '../components/ui/InfoCard'
import { LogoutButton } from '../components/ui/LogoutButton'
import { passwordSchema, type PasswordFormValues } from '../schemas/forms'
import { useAuthStore } from '../stores/useAuthStore'
import { useStaffStore } from '../stores/useStaffStore'
import { getKpiRange, type KpiPreset } from '../utils/staffKpi'
import { hasPermission, PERM } from '../utils/permissions'
import { getRoleLabel } from '../utils/roleLabel'

export function PersonalPage() {
  const user = useAuthStore((s) => s.user)
  const systemOtpEnabled = useAuthStore((s) => s.systemOtpEnabled)
  const refreshProfile = useAuthStore((s) => s.refreshProfile)
  const changePassword = useAuthStore((s) => s.changePassword)
  const updateTwoFactor = useAuthStore((s) => s.updateTwoFactor)

  const [showDisable2FA, setShowDisable2FA] = useState(false)
  const [disable2FAPassword, setDisable2FAPassword] = useState('')
  const [showDisable2FAPassword, setShowDisable2FAPassword] = useState(false)
  const [twoFactorSubmitting, setTwoFactorSubmitting] = useState(false)
  const [twoFactorError, setTwoFactorError] = useState<string | null>(null)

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

  const twoFactorEnabled = user?.twoFactorEnabled !== false

  const handleEnableTwoFactor = async () => {
    setTwoFactorError(null)
    setTwoFactorSubmitting(true)
    try {
      const res = await updateTwoFactor({ enabled: true })
      if (!res.ok) setTwoFactorError(res.error || 'Không thể bật bảo mật 2 lớp.')
    } finally {
      setTwoFactorSubmitting(false)
    }
  }

  const handleDisableTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!disable2FAPassword) {
      setTwoFactorError('Vui lòng nhập mật khẩu hiện tại để tắt bảo mật 2 lớp.')
      return
    }
    setTwoFactorError(null)
    setTwoFactorSubmitting(true)
    try {
      const res = await updateTwoFactor({ enabled: false, password: disable2FAPassword })
      if (res.ok) {
        setShowDisable2FA(false)
        setDisable2FAPassword('')
        setShowDisable2FAPassword(false)
      } else {
        setTwoFactorError(res.error || 'Không thể tắt bảo mật 2 lớp.')
      }
    } finally {
      setTwoFactorSubmitting(false)
    }
  }

  const name = user?.displayName || user?.username || ''
  const passwordType = showPasswords ? 'text' : 'password'

  return (
    <div className="min-w-0 space-y-5">
      <Reveal>
        {!user ? (
          <div className="surface space-y-4 p-5" role="status" aria-label="Đang tải thông tin cá nhân">
            <div className="flex items-center gap-3">
              <div className="shimmer size-12 shrink-0 rounded-full" />
              <div className="flex-1 space-y-2">
                <div className="shimmer h-4 w-40 rounded" />
                <div className="shimmer h-3 w-24 rounded" />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="shimmer h-10 rounded-lg" />
              <div className="shimmer h-10 rounded-lg" />
            </div>
          </div>
        ) : (
          <InfoCard
            title={user.displayName || user.username}
            subtitle={user.username ? `@${user.username}` : undefined}
            avatarText={name}
            fields={[
              {
                label: 'Vai trò',
                value: getRoleLabel(user.role),
                icon: ShieldCheck,
              },
              {
                label: 'Ngày tạo tài khoản',
                value: user.createdAt
                  ? new Date(user.createdAt).toLocaleDateString('vi-VN')
                  : '-',
                icon: CalendarDays,
                tabular: true,
              },
              {
                label: 'Email',
                value: user.email || '-',
                icon: Mail,
              },
              {
                label: 'Số điện thoại',
                value: user.phone || '-',
                icon: Phone,
                tabular: true,
              },
            ]}
          />
        )}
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

      <Reveal delay={60}>
        <ThemeSettingsCard />
      </Reveal>

      <Reveal delay={80}>
        <section className="surface space-y-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-fg">Bảo mật 2 lớp (OTP qua email)</h2>
                <Badge tone={twoFactorEnabled ? 'success' : 'warning'} size="sm">
                  {twoFactorEnabled ? 'Đang bật' : 'Đang tắt'}
                </Badge>
              </div>
              <p className="text-sm text-fg-muted">
                {twoFactorEnabled
                  ? `Khi đăng nhập, hệ thống sẽ gửi mã OTP về email ${user?.email || 'của bạn'}.`
                  : 'Tài khoản đang chỉ dùng mật khẩu khi đăng nhập. Khuyên dùng bật OTP để bảo mật hơn.'}
              </p>
            </div>

            {user &&
              (twoFactorEnabled ? (
                !showDisable2FA && (
                  <button
                    type="button"
                    disabled={twoFactorSubmitting}
                    onClick={() => {
                      setShowDisable2FA(true)
                      setTwoFactorError(null)
                      setDisable2FAPassword('')
                    }}
                    className="gap-1.5 btn btn-danger"
                  >
                    <ShieldOff className="size-4 shrink-0" aria-hidden />
                    <span>Tắt bảo mật 2 lớp</span>
                  </button>
                )
              ) : (
                <button
                  type="button"
                  disabled={twoFactorSubmitting}
                  onClick={() => void handleEnableTwoFactor()}
                  className="gap-1.5 btn btn-primary"
                >
                  <ShieldCheck className="size-4 shrink-0" aria-hidden />
                  <span>{twoFactorSubmitting ? 'Đang bật...' : 'Bật bảo mật 2 lớp'}</span>
                </button>
              ))}
          </div>

          {!systemOtpEnabled && (
            <div className="alert-warning text-xs">
              Hệ thống hiện đang tạm tắt gửi OTP toàn cục (cấu hình server). Cài đặt cá nhân của bạn
              vẫn được lưu và sẽ có hiệu lực ngay khi OTP hệ thống được bật lại.
            </div>
          )}

          {twoFactorError && (
            <div role="alert" className="alert-error py-2 text-xs">
              {twoFactorError}
            </div>
          )}

          {twoFactorEnabled && showDisable2FA && (
            <form
              onSubmit={(e) => void handleDisableTwoFactor(e)}
              className="space-y-3 rounded-xl border border-line bg-subtle/40 p-4 sm:max-w-md"
            >
              <p className="text-xs text-fg-soft">
                Nhập mật khẩu hiện tại để xác nhận tắt bảo mật 2 lớp cho tài khoản này.
              </p>
              <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
                Mật khẩu hiện tại
                <input
                  type={showDisable2FAPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={disable2FAPassword}
                  onChange={(e) => {
                    setDisable2FAPassword(e.target.value)
                    if (twoFactorError) setTwoFactorError(null)
                  }}
                  className="field h-10"
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-fg-soft">
                <input
                  type="checkbox"
                  checked={showDisable2FAPassword}
                  onChange={(e) => setShowDisable2FAPassword(e.target.checked)}
                />
                Hiện mật khẩu
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={twoFactorSubmitting}
                  className="btn btn-danger-solid"
                >
                  {twoFactorSubmitting ? 'Đang xác nhận...' : 'Xác nhận tắt'}
                </button>
                <button
                  type="button"
                  disabled={twoFactorSubmitting}
                  onClick={() => {
                    setShowDisable2FA(false)
                    setDisable2FAPassword('')
                    setShowDisable2FAPassword(false)
                    setTwoFactorError(null)
                  }}
                  className="btn btn-ghost"
                >
                  Hủy
                </button>
              </div>
            </form>
          )}
        </section>
      </Reveal>

      <Reveal delay={100}>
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

      <Reveal delay={100}>
        <div className="flex justify-center sm:justify-start">
          <LogoutButton className="btn btn-danger w-full sm:w-auto" />
        </div>
      </Reveal>
    </div>
  )
}