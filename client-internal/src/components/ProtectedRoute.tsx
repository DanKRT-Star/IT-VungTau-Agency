import { useEffect } from 'react'
import { Navigate, Outlet } from 'react-router-dom'
import { getDefaultRouteForUser } from '../configs/nav'
import { useAuthStore } from '../stores/useAuthStore'
import type { PermissionKey } from '../types/auth'
import { hasAnyPermission } from '../utils/permissions'
import { ForbiddenState } from './ForbiddenState'
import { LoadingState } from './ui/LoadingState'

// Điều hướng về trang đầu tiên người dùng thực sự có quyền xem (tránh đẩy dev/sales vào /dashboard bị chặn)
export function HomeRedirect() {
  const user = useAuthStore((s) => s.user)
  return <Navigate to={getDefaultRouteForUser(user)} replace />
}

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
    return <LoadingState variant="screen" label="Đang kiểm tra phiên đăng nhập..." />
  }
  if (!user || !accessToken) return <Navigate to="/login" replace />
  if (anyPermission && !hasAnyPermission(user, anyPermission)) {
    return <ForbiddenState />
  }
  return <Outlet />
}

export default ProtectedRoute
