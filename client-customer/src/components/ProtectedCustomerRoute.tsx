import { useEffect } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { usePortalAuthStore } from '../stores/usePortalAuthStore'
import { LoadingState } from './LoadingState'

export function ProtectedCustomerRoute({
  allowPasswordChangeOnly = false,
}: {
  allowPasswordChangeOnly?: boolean
}) {
  const customer = usePortalAuthStore((s) => s.customer)
  const accessToken = usePortalAuthStore((s) => s.accessToken)
  const initialized = usePortalAuthStore((s) => s.initialized)
  const location = useLocation()

  useEffect(() => {
    if (!initialized && !accessToken) {
      void usePortalAuthStore.getState().refreshSession()
    }
  }, [initialized, accessToken])

  if (!initialized && !accessToken) {
    return <LoadingState variant="screen" label="Đang kiểm tra phiên đăng nhập..." />
  }

  if (!customer || !accessToken) {
    return <Navigate to="/login" replace />
  }

  if (customer.mustChangePassword && !allowPasswordChangeOnly && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />
  }

  return <Outlet />
}

export default ProtectedCustomerRoute
