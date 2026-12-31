import { useEffect } from 'react'
import { Navigate, Outlet } from 'react-router-dom'
import { useAuthStore } from '../stores/useAuthStore'
import type { PermissionKey } from '../types/auth'
import { hasAnyPermission } from '../utils/permissions'

// anyPermission: vào được khi có ÍT NHẤT MỘT trong các quyền (không dựa vào role)
export function ProtectedRoute({ anyPermission }: { anyPermission?: PermissionKey[] }) {
  const user = useAuthStore((s) => s.user)
  const accessToken = useAuthStore((s) => s.accessToken)
  const initialized = useAuthStore((s) => s.initialized)

  useEffect(() => {
    if (!initialized && !accessToken) void useAuthStore.getState().refreshSession()
  }, [initialized, accessToken])

  // accessToken không được persist nên phải chờ refresh xong mới render trang
  if (!initialized && !accessToken) {
    return <div className="p-6 text-center text-sm text-fg-soft">Đang tải...</div>
  }
  if (!user || !accessToken) return <Navigate to="/login" replace />
  if (anyPermission && !hasAnyPermission(user, anyPermission)) {
    return <Navigate to="/dashboard" replace />
  }
  return <Outlet />
}

export default ProtectedRoute