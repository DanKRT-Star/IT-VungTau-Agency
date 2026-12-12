import { useEffect } from 'react'
import { Navigate, Outlet } from 'react-router-dom'
import { useAuthStore } from '../stores/useAuthStore'
import type { UserRole } from '../types/auth'

export function ProtectedRoute({ roles }: { roles?: UserRole[] }) {
  const user = useAuthStore((s) => s.user)
  const accessToken = useAuthStore((s) => s.accessToken)
  const initialized = useAuthStore((s) => s.initialized)

  useEffect(() => {
    if (!accessToken) useAuthStore.getState().refreshSession()
  }, [accessToken])

  // accessToken không được persist nên phải chờ refresh xong mới render trang
  if (!initialized && !accessToken) {
    return <div className="p-6 text-center text-sm text-mist-300">Đang tải...</div>
  }
  if (!user || !accessToken) return <Navigate to="/login" replace />
  if (roles && !roles.includes(user.role)) return <Navigate to="/dashboard" replace />
  return <Outlet />
}

export default ProtectedRoute