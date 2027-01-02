import { Check as IconCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Reveal } from '../components/Animation/Reveal'
import { getDefaultRouteForUser } from '../configs/nav'
import { useAuthStore } from '../stores/useAuthStore'
import { loginSchema } from '../schemas/forms'
import Logo from '../assets/Logo.png'
import type { z } from 'zod'

type LoginFormValues = z.infer<typeof loginSchema>

const OTP_LENGTH = 6

// Số giây còn lại tới mốc `target` (timestamp ms), cập nhật mỗi 250ms
function useSecondsLeft(target: number) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [])
  return Math.max(0, Math.ceil((target - now) / 1000))
}

const formatClock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

function OtpStep() {
  const navigate = useNavigate()
  const pending = useAuthStore((s) => s.pendingOtp)
  const loading = useAuthStore((s) => s.loading)
  const verifyOtp = useAuthStore((s) => s.verifyOtp)
  const resendOtp = useAuthStore((s) => s.resendOtp)
  const cancelOtp = useAuthStore((s) => s.cancelOtp)
  const [code, setCode] = useState('')

  const expiresIn = useSecondsLeft(pending?.expiresAt ?? 0)
  const resendIn = useSecondsLeft(pending?.resendAvailableAt ?? 0)
  const expired = expiresIn <= 0

  if (!pending) return null

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (code.length !== OTP_LENGTH || expired) return
    const ok = await verifyOtp(code)
    if (ok) navigate(getDefaultRouteForUser(useAuthStore.getState().user), { replace: true })
    else setCode('')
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
        <label htmlFor="otp" className="label">
          Mã xác thực (OTP)
        </label>
        <input
          id="otp"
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
        className="gap-1.5 btn btn-primary w-full py-2.5 text-sm"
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
  const user = useAuthStore((s) => s.user)
  const accessToken = useAuthStore((s) => s.accessToken)
  const loading = useAuthStore((s) => s.loading)
  const error = useAuthStore((s) => s.error)
  const pendingOtp = useAuthStore((s) => s.pendingOtp)
  const signIn = useAuthStore((s) => s.signIn)
  const clearError = useAuthStore((s) => s.clearError)

  const { register, handleSubmit } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { username: '', password: '' },
  })
  const [showPassword, setShowPassword] = useState(false)

  useEffect(() => {
    clearError()
  }, [clearError])

  if (user && accessToken) return <Navigate to={getDefaultRouteForUser(user)} replace />

  const submitLogin = async ({ username, password }: LoginFormValues) => {
    const result = await signIn(username, password)
    if (result === 'done') {
      navigate(getDefaultRouteForUser(useAuthStore.getState().user), { replace: true })
    }
    // result === 'otp': store đã có pendingOtp, giao diện tự chuyển sang bước nhập OTP
  }

  return (
    <div className="login-screen relative flex min-h-screen items-center justify-center bg-success p-4">
      <Reveal className="relative z-10 w-full max-w-sm">
        <div className="surface space-y-5 p-7 shadow-2xl shadow-overlay/30 backdrop-blur-md">
          <div className="space-y-1.5 text-center">
            <p className="text-[11px] font-semibold tracking-widest text-success">
              QUẢN LÝ DỰ ÁN IT VŨNG TÀU
            </p>
            <h1 className="text-2xl font-semibold tracking-tight text-fg">
              {pendingOtp ? 'Xác thực 2 bước' : 'Đăng nhập'}
            </h1>
            <p className="text-sm text-fg-muted">Hệ thống quản lý nội bộ</p>
          </div>

          {error && (
            <div role="alert" className="alert-error py-2">
              {error}
            </div>
          )}

          <div className="flex justify-center">
            <img src={Logo} className="w-1/2" alt="Logo" />
          </div>

          {pendingOtp ? (
            <OtpStep />
          ) : (
            <form onSubmit={handleSubmit(submitLogin)} className="space-y-5">
              <div>
                <label htmlFor="username" className="label">
                  Tên đăng nhập
                </label>
                <input
                  id="username"
                  autoComplete="username"
                  autoFocus
                  {...register('username')}
                  className="field"
                />
              </div>

              <div>
                <label htmlFor="password" className="label">
                  Mật khẩu
                </label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    {...register('password')}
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
      </Reveal>
    </div>
  )
}

export default LoginPage