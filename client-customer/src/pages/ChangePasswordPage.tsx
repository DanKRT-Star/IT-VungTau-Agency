import { AlertTriangle, KeyRound, LogOut, UserCog } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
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
  const loading = usePortalAuthStore((s) => s.loading)
  const refreshProfile = usePortalAuthStore((s) => s.refreshProfile)
  const changePassword = usePortalAuthStore((s) => s.changePassword)
  const signOut = usePortalAuthStore((s) => s.signOut)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPasswords, setShowPasswords] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [showProfileChange, setShowProfileChange] = useState(false)
  const [signingOut, setSigningOut] = useState(false)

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

    const ok = await changePassword({ currentPassword, newPassword })
    if (ok) {
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      navigate('/services', { replace: true })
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
          <p className="mt-3 text-sm text-fg-muted">Đang tải...</p>
        )}
      </div>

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
