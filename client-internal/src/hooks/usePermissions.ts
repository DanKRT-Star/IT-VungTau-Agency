import { useMemo } from 'react'
import { useAuthStore } from '../stores/useAuthStore'
import { PERM } from '../utils/permissions'

// Quyền là nguồn sự thật (user.permissions do backend trả về); role chỉ là chức danh.
// Mọi cờ `can...` bên dưới đều suy ra từ danh sách quyền, KHÔNG dựa vào role.
export function usePermissions() {
  const role = useAuthStore((s) => s.user?.role)
  const permissions = useAuthStore((s) => s.user?.permissions)

  return useMemo(() => {
    const owned = new Set(permissions ?? [])
    const has = (key: string) => owned.has(key)
    const hasAny = (...keys: string[]) => keys.some((key) => owned.has(key))
    const hasAll = (...keys: string[]) => keys.every((key) => owned.has(key))

    return {
      role,
      permissions: permissions ?? [],
      has,
      hasAny,
      hasAll,

      // Nhân sự & tài khoản
      canViewStaff: has(PERM.staffView),
      canManageStaff: has(PERM.staffManage),
      canViewAllKpi: has(PERM.kpiViewAll),
      canViewAllPresence: has(PERM.presenceViewAll),
      tracksPresence: has(PERM.presenceTrack),
      hasOwnKpi: has(PERM.kpiViewOwn),

      // Khách hàng
      canViewCustomers: has(PERM.customerView),
      canManageCustomers: has(PERM.customerManage),
      canDeleteCustomers: has(PERM.customerDelete),
      canViewAllCustomers: has(PERM.customerViewAll),
      canManageCustomerAccounts: has(PERM.customerAccountManage),

      // Dự án
      canViewProjects: has(PERM.projectView),
      canCreateProject: has(PERM.projectCreate),
      canManageProjects: has(PERM.projectManage),
      canDeleteProjects: has(PERM.projectDelete),
      canReopenProjects: has(PERM.projectReopen),
      canRunReminders: has(PERM.projectRunReminders),
      canViewAllProjects: has(PERM.projectViewAll),
      canAssignLead: has(PERM.projectAssignLead),
      canBeLead: has(PERM.projectLead),

      // Workspace & chỉ tiêu
      canManageWorkspace: has(PERM.workspaceManage),
      canAccessAllWorkspaces: has(PERM.workspaceAccessAll),
      canManageTargets: has(PERM.targetManage),

      // Dịch vụ & đối tác
      canViewServices: has(PERM.serviceView),
      canManageServices: has(PERM.serviceManage),
      canDeleteServices: has(PERM.serviceDelete),
      canViewVendors: has(PERM.vendorView),
      canManageVendors: has(PERM.vendorManage),
      canDeleteVendors: has(PERM.vendorDelete),
      canViewSupporters: has(PERM.supporterView),
      canManageSupporters: has(PERM.supporterManage),
      canDeleteSupporters: has(PERM.supporterDelete),

      // Tài chính & hệ thống
      canViewInvoices: has(PERM.invoiceView),
      canUpdatePayment: has(PERM.invoiceUpdatePayment),
      canViewStats: has(PERM.statsView),
      canViewAllFinance: has(PERM.financeViewAll),
      canViewTickets: has(PERM.ticketView),
      canCreateTickets: has(PERM.ticketCreate),
      canManageTickets: has(PERM.ticketManage),
      canApproveServiceTickets: has(PERM.ticketApproveService),
      canApproveProfileTickets: has(PERM.ticketApproveProfile),
      canViewAllTickets: has(PERM.ticketViewAll),
      canViewAudit: has(PERM.auditView),
    }
  }, [role, permissions])
}

export type AppPermissions = ReturnType<typeof usePermissions>
