import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Reveal } from '../components/Animation/Reveal'
import { useAuthStore } from '../stores/useAuthStore'
import { loginSchema } from '../schemas/forms'
import Logo from '../assets/Logo.png'
import type { z } from 'zod'

type LoginFormValues = z.infer<typeof loginSchema>

export function LoginPage() {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const accessToken = useAuthStore((s) => s.accessToken)
  const loading = useAuthStore((s) => s.loading)
  const error = useAuthStore((s) => s.error)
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

  if (user && accessToken) return <Navigate to="/dashboard" replace />

  const submitLogin = async ({ username, password }: LoginFormValues) => {
    const ok = await signIn(username, password)
    if (ok) navigate('/dashboard', { replace: true })
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-rev p-4">
      <Reveal className="relative z-10 w-full max-w-sm">
        <form
          onSubmit={handleSubmit(submitLogin)}
          className="surface space-y-5 p-7 shadow-2xl shadow-black/30 backdrop-blur-md"
        >
          <div className="space-y-1.5 text-center">
            <p className="text-[11px] font-semibold tracking-widest text-rev">
              QUẢN LÝ DỰ ÁN IT VŨNG TÀU
            </p>
            <h1 className="text-2xl font-semibold tracking-tight text-mist-100">Đăng nhập</h1>
            <p className="text-sm text-mist-400">Hệ thống quản lý nội bộ</p>
          </div>

          {error && (
            <div role="alert" className="alert-error py-2">
              {error}
            </div>
          )}

          <div className='flex justify-center'>
            <img src={Logo} className='w-1/2' alt="Logo" />
          </div>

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
                className="absolute inset-y-0 right-0 px-3 text-xs font-medium text-mist-400 transition-colors hover:text-mist-100"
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
      </Reveal>
    </div>
  )
}

export default LoginPage