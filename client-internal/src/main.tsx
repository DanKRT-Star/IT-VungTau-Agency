import { StrictMode, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom'
import './index.css'
import App from './App'
import { HomeRedirect, ProtectedRoute } from './components/ProtectedRoute'
import { RouteError } from './components/RouteError'
import { LoadingState } from './components/ui/LoadingState'
import { LoginPage } from './pages/LoginPage'
import { initTheme } from './utils/theme'
import { PERM } from './utils/permissions'
import { purgeLegacyStorage } from './stores/resetAllStores'
import { Toaster } from 'sonner'

// Tải trang theo nhu cầu: người dùng chỉ tải mã của trang đang mở, thay vì toàn bộ ứng dụng ngay từ đầu
const lazyPage = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) => ({
  lazy: async () => ({ Component: (await load())[name] }),
})

initTheme()
purgeLegacyStorage()

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <ProtectedRoute />,
    errorElement: <RouteError />,
    hydrateFallbackElement: <LoadingState variant="screen" label="Đang tải..." />,
    children: [
      {
        path: '/',
        element: <App />,
        children: [
          { index: true, element: <HomeRedirect /> },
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
            element: (
              <ProtectedRoute
                anyPermission={[PERM.statsView, PERM.ticketView, PERM.projectView]}
              />
            ),
            children: [
              { path: 'reviews', ...lazyPage(() => import('./pages/ReviewsPage'), 'ReviewsPage') },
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
            element: (
              <ProtectedRoute
                anyPermission={[
                  PERM.staffView,
                  PERM.staffManage,
                  PERM.kpiViewAll,
                  PERM.presenceViewAll,
                  PERM.staffResetPassword,
                ]}
              />
            ),
            children: [
              { index: true, ...lazyPage(() => import('./pages/StaffPage'), 'StaffPage') },
              { path: ':id', ...lazyPage(() => import('./pages/StaffDetailsPage'), 'StaffDetailsPage') },
            ],
          },
          { path: '*', element: <HomeRedirect /> },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
    <Toaster position="top-right" richColors />
  </StrictMode>,
)