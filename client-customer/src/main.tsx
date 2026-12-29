import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom'
import { Toaster } from 'sonner'
import './index.css'
import App from './App'
import { ProtectedCustomerRoute } from './components/ProtectedCustomerRoute'
import { RouteError } from './components/RouteError'
import { LoginPage } from './pages/LoginPage'
import { ServicesPage } from './pages/ServicesPage'
import { InvoicesPage } from './pages/InvoicesPage'
import { TicketsPage } from './pages/TicketsPage'
import { TicketDetailPage } from './pages/TicketDetailPage'
import { ChatPage } from './pages/ChatPage'
import { ChangePasswordPage } from './pages/ChangePasswordPage'
import { getSavedTheme } from './utils/theme'

document.documentElement.dataset.theme = getSavedTheme()

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <ProtectedCustomerRoute />,
    errorElement: <RouteError />,
    children: [
      {
        path: '/',
        element: <App />,
        children: [
          { index: true, element: <Navigate to="/services" replace /> },
          { path: 'services', element: <ServicesPage /> },
          { path: 'invoices', element: <InvoicesPage /> },
          { path: 'tickets', element: <TicketsPage /> },
          { path: 'tickets/:id', element: <TicketDetailPage /> },
          { path: 'chat', element: <ChatPage /> },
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
        children: [{ path: '/change-password', element: <ChangePasswordPage /> }],
      },
    ],
  },
  { path: '*', element: <Navigate to="/services" replace /> },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
    <Toaster position="top-right" richColors />
  </StrictMode>
)
