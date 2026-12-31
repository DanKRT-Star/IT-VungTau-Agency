import { Check as IconCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import Logo from '../assets/Logo.png'
import { usePortalAuthStore } from '../stores/usePortalAuthStore'

const OTP_LENGTH = 6

function useSecondsLeft(target: number) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [])
  return Math.max(0, Math.ceil((target - now) / 1000))
}

const formatClock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

function OtpStep() {
  const navigate = useNavigate()
  const pending = usePortalAuthStore((s) => s.pendingOtp)
  const loading = usePortalAuthStore((s) => s.loading)
  const verifyOtp = usePortalAuthStore((s) => s.verifyOtp)
  const resendOtp = usePortalAuthStore((s) => s.resendOtp)
  const cancelOtp = usePortalAuthStore((s) => s.cancelOtp)
  const [code, setCode] = useState('')

  const expiresIn = useSecondsLeft(pending?.expiresAt ?? 0)
  const resendIn = useSecondsLeft(pending?.resendAvailableAt ?? 0)
  const expired = expiresIn <= 0

  if (!pending) return null

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (code.length !== OTP_LENGTH || expired) return
    const ok = await verifyOtp(code)
    if (ok) {
      const next = usePortalAuthStore.getState().customer?.mustChangePassword
        ? '/change-password'
        : '/services'
      navigate(next, { replace: true })
    } else {
      setCode('')
    }
  }

  const resend = async () => {
    const ok = await resendOtp()
    if (ok) setCode('')
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <p className="text-center text-sm text-fg-muted">
        Nhập mã gồm {OTP_LENGTH} chữ số đã gửi tới <strong>{pending.email}</strong>
      </p>

      <div>
        <label htmlFor="portal-otp" className="label">
          Mã xác thực (OTP)
        </label>
        <input
          id="portal-otp"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          maxLength={OTP_LENGTH}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, OTP_LENGTH))}
          className="field text-center text-xl tracking-[0.5em]"
          placeholder="••••••"
        />
        <p
          className={`mt-1.5 text-center text-xs ${expired ? 'text-danger' : 'text-fg-muted'}`}
          aria-live="polite"
        >
          {expired ? 'Mã đã hết hạn. Hãy gửi lại mã mới.' : `Mã hết hạn sau ${formatClock(expiresIn)}`}
        </p>
      </div>

      <button
        type="submit"
        disabled={loading || expired || code.length !== OTP_LENGTH}
        className="btn btn-primary w-full py-2.5 text-sm"
      >
        <IconCheck className="size-4 shrink-0" aria-hidden />
        <span>{loading ? 'Đang xác thực...' : 'Xác nhận'}</span>
      </button>

      <div className="flex items-center justify-between text-xs">
        <button
          type="button"
          onClick={cancelOtp}
          disabled={loading}
          className="text-fg-muted transition-colors hover:text-fg"
        >
          ← Quay lại
        </button>
        <button
          type="button"
          onClick={resend}
          disabled={loading || resendIn > 0}
          className="font-medium text-fg-muted transition-colors hover:text-fg disabled:opacity-50"
        >
          {resendIn > 0 ? `Gửi lại mã (${resendIn}s)` : 'Gửi lại mã'}
        </button>
      </div>
    </form>
  )
}

export function LoginPage() {
  const navigate = useNavigate()
  const customer = usePortalAuthStore((s) => s.customer)
  const accessToken = usePortalAuthStore((s) => s.accessToken)
  const loading = usePortalAuthStore((s) => s.loading)
  const error = usePortalAuthStore((s) => s.error)
  const pendingOtp = usePortalAuthStore((s) => s.pendingOtp)
  const signIn = usePortalAuthStore((s) => s.signIn)
  const clearError = usePortalAuthStore((s) => s.clearError)

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  useEffect(() => {
    clearError()
  }, [clearError])

  if (customer && accessToken) {
    return <Navigate to={customer.mustChangePassword ? '/change-password' : '/services'} replace />
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const result = await signIn(username, password)
    if (result === 'done') {
      const next = usePortalAuthStore.getState().customer?.mustChangePassword
        ? '/change-password'
        : '/services'
      navigate(next, { replace: true })
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas p-4">
      <div className="surface w-full max-w-sm space-y-5 p-7 shadow-2xl shadow-overlay/30">
        <div className="space-y-1.5 text-center">
          <p className="text-[11px] font-semibold tracking-widest text-primary">
            IT VUNGTAU AGENCY
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">
            {pendingOtp ? 'Xác thực 2 bước' : 'Cổng khách hàng'}
          </h1>
          <p className="text-sm text-fg-muted">Theo dõi dự án và gói dịch vụ của bạn</p>
        </div>

        {error && (
          <div role="alert" className="alert-error py-2">
            {error}
          </div>
        )}

        <div className="flex justify-center">
          <img src={Logo} width={144} height={144} className="size-36 object-contain" alt="IT VungTau Agency" />
        </div>

        {pendingOtp ? (
          <OtpStep />
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div>
              <label htmlFor="portal-login-username" className="label">
                Tên đăng nhập
              </label>
              <input
                id="portal-login-username"
                required
                autoComplete="username"
                autoFocus
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="field"
              />
            </div>

            <div>
              <label htmlFor="portal-login-password" className="label">
                Mật khẩu
              </label>
              <div className="relative">
                <input
                  id="portal-login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="field pr-16"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-pressed={showPassword}
                  className="absolute inset-y-0 right-0 px-3 text-xs font-medium text-fg-muted transition-colors hover:text-fg"
                >
                  {showPassword ? 'Ẩn' : 'Hiện'}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="btn btn-primary w-full py-2.5 text-sm"
            >
              {loading ? 'Đang đăng nhập...' : 'Đăng nhập'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}

export default LoginPage
