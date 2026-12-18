import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom'
import './index.css'
import App from './App'
import { ProtectedRoute } from './components/ProtectedRoute'
import { LoginPage } from './pages/LoginPage'
import { DashboardPage } from './pages/DashboardPage'
import { CustomersPage } from './pages/CustomersPage'
import { VendorsPage } from './pages/VendorsPage'
import { VendorDetailPage } from './pages/VendorDetailPage'
import { ServicesPage } from './pages/ServicesPage'
import { PackageDetailPage } from './pages/PackageDetailPage'
import { PriceListPage } from './pages/PriceListPage'
import { ProjectsPage } from './pages/ProjectsPage'
import { ProjectDetailPage } from './pages/ProjectDetailPage'
import { CustomerDetailPage } from './pages/CustomerDetailPage'
import { AuditLogPage } from './pages/AuditLogPage'
import { StaffPage } from './pages/StaffPage'
import { StaffDetailsPage } from './pages/StaffDetailsPage'
import { InvoicesPage } from './pages/InvoicesPage'
import { PersonalPage } from './pages/PersonalPage'
import { getSavedTheme } from './utils/theme'
import { PERM } from './utils/permissions'
import { purgeLegacyStorage } from './stores/resetAllStores'
import { Toaster } from 'sonner'
import { WorkspacePage } from './pages/WorkspacePage'
import { BoardDetailPage } from './pages/BoardDetailPage'

document.documentElement.dataset.theme = getSavedTheme()
purgeLegacyStorage()

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <ProtectedRoute />,
    children: [
      {
        path: '/',
        element: <App />,
        children: [
          { index: true, element: <Navigate to="/dashboard" replace /> },
          { path: 'dashboard', element: <DashboardPage /> },
          // Mỗi nhóm trang cần đúng quyền xem tương ứng (backend vẫn kiểm tra lại ở từng API)
          {
            element: <ProtectedRoute anyPermission={[PERM.projectView]} />,
            children: [
              { path: 'projects', element: <ProjectsPage /> },
              { path: 'projects/:id', element: <ProjectDetailPage /> },
            ],
          },
          {
            element: <ProtectedRoute anyPermission={[PERM.customerView]} />,
            children: [
              { path: 'customers', element: <CustomersPage /> },
              { path: 'customers/:id', element: <CustomerDetailPage /> },
            ],
          },
          {
            element: <ProtectedRoute anyPermission={[PERM.vendorView, PERM.supporterView]} />,
            children: [{ path: 'vendors', element: <VendorsPage /> }],
          },
          {
            element: <ProtectedRoute anyPermission={[PERM.vendorView]} />,
            children: [{ path: 'vendors/:id', element: <VendorDetailPage /> }],
          },
          {
            element: <ProtectedRoute anyPermission={[PERM.serviceView]} />,
            children: [
              { path: 'services', element: <ServicesPage /> },
              { path: 'services/price-list', element: <PriceListPage /> },
              { path: 'services/:serviceId/packages/:packageId', element: <PackageDetailPage /> },
            ],
          },
          {
            element: <ProtectedRoute anyPermission={[PERM.invoiceView]} />,
            children: [{ path: 'invoices', element: <InvoicesPage /> }],
          },
          { path: 'personal', element: <PersonalPage /> },
          { path: 'workspace', element: <WorkspacePage/>},
          { path: 'workspace/:workspaceId', element: <BoardDetailPage/>},
          {
            path: 'audit-logs',
            element: <ProtectedRoute anyPermission={[PERM.auditView]} />,
            children: [{ index: true, element: <AuditLogPage /> }],
          },
          {
            path: 'staff',
            element: <ProtectedRoute anyPermission={[PERM.staffManage]} />,
            children: [
              { index: true, element: <StaffPage /> },
              { path: ':id', element: <StaffDetailsPage /> },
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