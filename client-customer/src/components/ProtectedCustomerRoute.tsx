import { useEffect } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { usePortalAuthStore } from '../stores/usePortalAuthStore'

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
    return <div className="p-6 text-center text-sm text-fg-soft">Đang tải...</div>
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
