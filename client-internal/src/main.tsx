import { StrictMode, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom'
import './index.css'
import App from './App'
import { ProtectedRoute } from './components/ProtectedRoute'
import { RouteError } from './components/RouteError'
import { LoginPage } from './pages/LoginPage'
import { getSavedTheme } from './utils/theme'
import { PERM } from './utils/permissions'
import { purgeLegacyStorage } from './stores/resetAllStores'
import { Toaster } from 'sonner'

// Tải trang theo nhu cầu: người dùng chỉ tải mã của trang đang mở, thay vì toàn bộ ứng dụng ngay từ đầu
const lazyPage = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) => ({
  lazy: async () => ({ Component: (await load())[name] }),
})

document.documentElement.dataset.theme = getSavedTheme()
purgeLegacyStorage()

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <ProtectedRoute />,
    errorElement: <RouteError />,
    hydrateFallbackElement: (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-fg-muted">
        Đang tải...
      </div>
    ),
    children: [
      {
        path: '/',
        element: <App />,
        children: [
          { index: true, element: <Navigate to="/dashboard" replace /> },
          { path: 'dashboard', ...lazyPage(() => import('./pages/DashboardPage'), 'DashboardPage') },
          // Mỗi nhóm trang cần đúng quyền xem tương ứng (backend vẫn kiểm tra lại ở từng API)
          {
            element: <ProtectedRoute anyPermission={[PERM.projectView]} />,
            children: [
              { path: 'projects', ...lazyPage(() => import('./pages/ProjectsPage'), 'ProjectsPage') },
              { path: 'projects/:id', ...lazyPage(() => import('./pages/ProjectDetailPage'), 'ProjectDetailPage') },
            ],
          },
          {
            element: <ProtectedRoute anyPermission={[PERM.customerView]} />,
            children: [
              { path: 'customers', ...lazyPage(() => import('./pages/CustomersPage'), 'CustomersPage') },
              { path: 'customers/:id', ...lazyPage(() => import('./pages/CustomerDetailPage'), 'CustomerDetailPage') },
              { path: 'chat', ...lazyPage(() => import('./pages/ChatPage'), 'ChatPage') },
            ],
          },
          {
            element: <ProtectedRoute anyPermission={[PERM.ticketView]} />,
            children: [
              { path: 'tickets', ...lazyPage(() => import('./pages/TicketsPage'), 'TicketsPage') },
              { path: 'tickets/:id', ...lazyPage(() => import('./pages/TicketDetailPage'), 'TicketDetailPage') },
            ],
          },
          {
            element: <ProtectedRoute anyPermission={[PERM.vendorView, PERM.supporterView]} />,
            children: [{ path: 'vendors', ...lazyPage(() => import('./pages/VendorsPage'), 'VendorsPage') }],
          },
          {
            element: <ProtectedRoute anyPermission={[PERM.vendorView]} />,
            children: [{ path: 'vendors/:id', ...lazyPage(() => import('./pages/VendorDetailPage'), 'VendorDetailPage') }],
          },
          {
            element: <ProtectedRoute anyPermission={[PERM.serviceView]} />,
            children: [
              { path: 'services', ...lazyPage(() => import('./pages/ServicesPage'), 'ServicesPage') },
              { path: 'services/price-list', ...lazyPage(() => import('./pages/PriceListPage'), 'PriceListPage') },
              { path: 'services/:serviceId/packages/:packageId', ...lazyPage(() => import('./pages/PackageDetailPage'), 'PackageDetailPage') },
            ],
          },
          {
            element: <ProtectedRoute anyPermission={[PERM.invoiceView]} />,
            children: [{ path: 'invoices', ...lazyPage(() => import('./pages/InvoicesPage'), 'InvoicesPage') }],
          },
          { path: 'personal', ...lazyPage(() => import('./pages/PersonalPage'), 'PersonalPage') },
          { path: 'workspace', ...lazyPage(() => import('./pages/WorkspacePage'), 'WorkspacePage')},
          { path: 'workspace/:workspaceId', ...lazyPage(() => import('./pages/BoardDetailPage'), 'BoardDetailPage')},
          {
            path: 'audit-logs',
            element: <ProtectedRoute anyPermission={[PERM.auditView]} />,
            children: [{ index: true, ...lazyPage(() => import('./pages/AuditLogPage'), 'AuditLogPage') }],
          },
          {
            path: 'staff',
            element: <ProtectedRoute anyPermission={[PERM.staffManage]} />,
            children: [
              { index: true, ...lazyPage(() => import('./pages/StaffPage'), 'StaffPage') },
              { path: ':id', ...lazyPage(() => import('./pages/StaffDetailsPage'), 'StaffDetailsPage') },
            ],
          },
          { path: '*', element: <Navigate to="/dashboard" replace /> },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/dashboard" replace /> },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
    <Toaster position="top-right" richColors />
  </StrictMode>,
)