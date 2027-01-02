import { lazy, StrictMode, Suspense, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom'
import { Toaster } from 'sonner'
import './index.css'
import App from './App'
import { ProtectedCustomerRoute } from './components/ProtectedCustomerRoute'
import { RouteError } from './components/RouteError'
import { LoadingState } from './components/LoadingState'
import { getSavedTheme, initTheme } from './utils/theme'

const LoginPage = lazy(() => import('./pages/LoginPage'))
const ServicesPage = lazy(() => import('./pages/ServicesPage'))
const ProjectDetailPage = lazy(() => import('./pages/ProjectDetailPage'))
const InvoicesPage = lazy(() => import('./pages/InvoicesPage'))
const TicketsPage = lazy(() => import('./pages/TicketsPage'))
const TicketDetailPage = lazy(() => import('./pages/TicketDetailPage'))
const ChatPage = lazy(() => import('./pages/ChatPage'))
const ChangePasswordPage = lazy(() => import('./pages/ChangePasswordPage'))

initTheme()

const PageFallback = () => <LoadingState variant="screen" label="Đang tải trang..." />

const withSuspense = (node: React.ReactNode) => (
  <Suspense fallback={<PageFallback />}>{node}</Suspense>
)

export function ThemedToaster() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    getSavedTheme() === 'light' ? 'light' : 'dark'
  )
  useEffect(() => {
    const observer = new MutationObserver(() => {
      const current = document.documentElement.dataset.theme
      setTheme(current === 'light' ? 'light' : 'dark')
    })
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    })
    return () => observer.disconnect()
  }, [])
  return <Toaster position="top-right" richColors theme={theme} />
}

const router = createBrowserRouter([
  { path: '/login', element: withSuspense(<LoginPage />) },
  {
    element: <ProtectedCustomerRoute />,
    errorElement: <RouteError />,
    children: [
      {
        path: '/',
        element: <App />,
        children: [
          { index: true, element: <Navigate to="/services" replace /> },
          { path: 'services', element: withSuspense(<ServicesPage />) },
          { path: 'services/:id', element: withSuspense(<ProjectDetailPage />) },
          { path: 'invoices', element: withSuspense(<InvoicesPage />) },
          { path: 'tickets', element: withSuspense(<TicketsPage />) },
          { path: 'tickets/:id', element: withSuspense(<TicketDetailPage />) },
          { path: 'chat', element: withSuspense(<ChatPage />) },
        ],
      },
    ],
  },
  {
    element: <ProtectedCustomerRoute allowPasswordChangeOnly />,
    errorElement: <RouteError />,
    children: [
      {
        element: <App />,
        children: [{ path: '/change-password', element: withSuspense(<ChangePasswordPage />) }],
      },
    ],
  },
  { path: '*', element: <Navigate to="/services" replace /> },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
    <ThemedToaster />
  </StrictMode>
)
