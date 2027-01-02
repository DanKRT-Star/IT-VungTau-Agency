import { AlertTriangle, KeyRound, LogOut, ShieldCheck, ShieldOff, UserCog } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Reveal } from '../components/Reveal'
import { ThemeSettingsCard } from '../components/ThemeSettingsCard'
import { ProfileChangeModal } from '../components/Ticket/ProfileChangeModal'
import { disconnectPortalSocket } from '../services/socketClient'
import { usePortalAuthStore } from '../stores/usePortalAuthStore'

const MIN_PASSWORD_LENGTH = 8
const MAX_PASSWORD_BYTES = 72

function InfoItem({ label, value }: { label: string; value?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="mt-0.5 wrap-break-word text-sm font-medium text-fg">{value || '-'}</dd>
    </div>
  )
}

export function ChangePasswordPage() {
  const navigate = useNavigate()
  const customer = usePortalAuthStore((s) => s.customer)
  const systemOtpEnabled = usePortalAuthStore((s) => s.systemOtpEnabled)
  const loading = usePortalAuthStore((s) => s.loading)
  const refreshProfile = usePortalAuthStore((s) => s.refreshProfile)
  const changePassword = usePortalAuthStore((s) => s.changePassword)
  const updateTwoFactor = usePortalAuthStore((s) => s.updateTwoFactor)
  const signOut = usePortalAuthStore((s) => s.signOut)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPasswords, setShowPasswords] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [showProfileChange, setShowProfileChange] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [showDisable2FA, setShowDisable2FA] = useState(false)
  const [disable2FAPassword, setDisable2FAPassword] = useState('')
  const [showDisable2FAPassword, setShowDisable2FAPassword] = useState(false)
  const [twoFactorSubmitting, setTwoFactorSubmitting] = useState(false)
  const [twoFactorError, setTwoFactorError] = useState<string | null>(null)

  useEffect(() => {
    void refreshProfile()
  }, [refreshProfile])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)

    if (!currentPassword || !newPassword || !confirmPassword) {
      setFormError('Vui lòng nhập đầy đủ các trường mật khẩu.')
      return
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setFormError(`Mật khẩu mới phải có ít nhất ${MIN_PASSWORD_LENGTH} ký tự.`)
      return
    }
    if (new TextEncoder().encode(newPassword).length > MAX_PASSWORD_BYTES) {
      setFormError(`Mật khẩu mới tối đa ${MAX_PASSWORD_BYTES} byte.`)
      return
    }
    if (newPassword === currentPassword) {
      setFormError('Mật khẩu mới phải khác mật khẩu hiện tại.')
      return
    }
    if (newPassword !== confirmPassword) {
      setFormError('Mật khẩu nhập lại không khớp.')
      return
    }

    const wasMustChange = Boolean(customer?.mustChangePassword)
    const ok = await changePassword({ currentPassword, newPassword })
    if (ok) {
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      if (wasMustChange) {
        navigate('/services', { replace: true })
      }
    }
  }

  const handleSignOut = async () => {
    setSigningOut(true)
    try {
      disconnectPortalSocket()
      await signOut()
      navigate('/login', { replace: true })
    } finally {
      setSigningOut(false)
    }
  }

  const twoFactorEnabled = customer?.twoFactorEnabled !== false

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

  const inputType = showPasswords ? 'text' : 'password'

  return (
    <div className="space-y-5">
      {customer?.mustChangePassword && (
        <div role="status" className="alert-warning flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">Yêu cầu đổi mật khẩu lần đầu</p>
            <p className="mt-0.5 text-xs">
              Tài khoản đang sử dụng mật khẩu do quản trị viên cấp hoặc đặt lại. Hãy đổi mật khẩu mới
              để tiếp tục xem dịch vụ.
            </p>
          </div>
        </div>
      )}

      <Reveal>
        <div className="surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-lg font-semibold text-fg">Thông tin tài khoản khách hàng</h1>
          {customer && !customer.mustChangePassword && (
            <button
              type="button"
              onClick={() => setShowProfileChange(true)}
              className="btn btn-ghost"
            >
              <UserCog className="size-4 shrink-0" aria-hidden />
              <span>Yêu cầu đổi thông tin</span>
            </button>
          )}
        </div>
        {customer ? (
          <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <InfoItem label="Khách hàng" value={customer.fullName} />
            <InfoItem label="Tên đăng nhập" value={customer.username} />
            <InfoItem label="Email" value={customer.email} />
            <InfoItem label="Số điện thoại" value={customer.phone} />
            <InfoItem label="Địa chỉ" value={customer.address} />
            {customer.customerType === 'business' ? (
              <>
                <InfoItem label="Mã số thuế" value={customer.taxCode} />
                <InfoItem label="Người đại diện" value={customer.representativeName} />
                <InfoItem label="SĐT người đại diện" value={customer.representativePhone} />
              </>
            ) : (
              <InfoItem label="CCCD" value={customer.cccd} />
            )}
          </dl>
        ) : (
          <dl
            className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
            role="status"
            aria-label="Đang tải thông tin tài khoản"
          >
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="space-y-1.5">
                <div className="shimmer h-3 w-20 rounded" />
                <div className="shimmer h-4 w-36 rounded" />
              </div>
            ))}
          </dl>
        )}
        </div>
      </Reveal>

      {customer && !customer.mustChangePassword && (
        <Reveal delay={50}>
          <section className="surface space-y-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-fg">Bảo mật 2 lớp (OTP qua email)</h2>
                <span
                  className={
                    twoFactorEnabled
                      ? 'inline-flex items-center rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-semibold text-success'
                      : 'inline-flex items-center rounded-full bg-warning/10 px-2 py-0.5 text-[11px] font-semibold text-warning'
                  }
                >
                  {twoFactorEnabled ? 'Đang bật' : 'Đang tắt'}
                </span>
              </div>
              <p className="text-sm text-fg-muted">
                {twoFactorEnabled
                  ? `Khi đăng nhập, hệ thống sẽ gửi mã OTP về email ${customer.email || 'của bạn'}.`
                  : 'Tài khoản đang chỉ dùng mật khẩu khi đăng nhập. Khuyên dùng bật OTP để bảo mật hơn.'}
              </p>
            </div>

            {twoFactorEnabled ? (
              !showDisable2FA && (
                <button
                  type="button"
                  disabled={twoFactorSubmitting}
                  onClick={() => {
                    setShowDisable2FA(true)
                    setTwoFactorError(null)
                    setDisable2FAPassword('')
                  }}
                  className="btn btn-danger"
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
                className="btn btn-primary"
              >
                <ShieldCheck className="size-4 shrink-0" aria-hidden />
                <span>{twoFactorSubmitting ? 'Đang bật...' : 'Bật bảo mật 2 lớp'}</span>
              </button>
            )}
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
                  className="btn bg-danger text-destructive-foreground hover:bg-danger/90"
                >
                  {twoFactorSubmitting ? 'Đang xác nhận...' : 'Xác nhận tắt'}
                </button>
                <button
                  type="button"
                  disabled={twoFactorSubmitting}
                  onClick={() => {
                    setShowDisable2FA(false)
                    setDisable2FAPassword('')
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
      )}

      <Reveal delay={90}>
        <ThemeSettingsCard />
      </Reveal>

      <Reveal delay={130}>
        <form onSubmit={(e) => void handleSubmit(e)} className="surface space-y-4 p-5">
        <div>
          <h2 className="text-base font-semibold text-fg">Đổi mật khẩu</h2>
          <p className="mt-1 text-sm text-fg-muted">
            Sau khi đổi mật khẩu, các thiết bị khác đang đăng nhập tài khoản này sẽ bị đăng xuất.
          </p>
        </div>

        {formError && (
          <div role="alert" className="alert-error py-2 text-xs">
            {formError}
          </div>
        )}

        <div className="grid gap-4 sm:max-w-md">
          <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
            Mật khẩu hiện tại
            <input
              type={inputType}
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="field h-10"
            />
          </label>

          <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
            Mật khẩu mới
            <input
              type={inputType}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder={`Tối thiểu ${MIN_PASSWORD_LENGTH} ký tự`}
              className="field h-10"
            />
          </label>

          <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
            Nhập lại mật khẩu mới
            <input
              type={inputType}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="field h-10"
            />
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
          <button type="submit" disabled={loading} className="btn btn-primary">
            <KeyRound className="size-4 shrink-0" aria-hidden />
            <span>{loading ? 'Đang đổi...' : 'Đổi mật khẩu'}</span>
          </button>
        </div>
        </form>
      </Reveal>

      <Reveal delay={170}>
        <div className="surface flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h2 className="text-base font-semibold text-fg">Đăng xuất</h2>
          <p className="mt-1 text-sm text-fg-muted">
            Kết thúc phiên đăng nhập trên thiết bị này.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleSignOut()}
          disabled={signingOut}
          className="btn btn-danger"
        >
          <LogOut className="size-4 shrink-0" aria-hidden />
          <span>{signingOut ? 'Đang đăng xuất...' : 'Đăng xuất'}</span>
        </button>
        </div>
      </Reveal>

      {showProfileChange && customer && (
        <ProfileChangeModal
          customer={customer}
          onClose={() => setShowProfileChange(false)}
          onSaved={(created) => {
            setShowProfileChange(false)
            navigate(`/tickets/${created._id}`)
          }}
        />
      )}
    </div>
  )
}

export default ChangePasswordPage
