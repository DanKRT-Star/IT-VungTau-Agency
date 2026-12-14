import { useAuthStore } from '../stores/useAuthStore'

export interface AppPermissions {
  role: string | undefined
  isAdmin: boolean
  isPm: boolean
  isStaff: boolean
  /** Admin hoặc PM (dùng chung cho sửa danh mục/khách hàng/NCC/gói, tạo dự án, quản lý chỉ tiêu...) */
  isManagerOrAdmin: boolean
  /** Alias ngữ nghĩa theo từng trang để code dễ đọc */
  canEdit: boolean
  canDelete: boolean
  canCreateProject: boolean
  canRunReminders: boolean
  canUpdatePayment: boolean
  canManageTargets: boolean
  canViewDashboard: boolean
}

export function usePermissions(): AppPermissions {
  const role = useAuthStore((s) => s.user?.role)

  const isAdmin = role === 'admin'
  const isPm = role === 'pm'
  const isStaff = role === 'pm' || role === 'dev'
  const isManagerOrAdmin = isAdmin || isPm

  return {
    role,
    isAdmin,
    isPm,
    isStaff,
    isManagerOrAdmin,
    canEdit: isManagerOrAdmin,
    canDelete: isAdmin,
    canCreateProject: isManagerOrAdmin,
    canRunReminders: isAdmin,
    canUpdatePayment: isManagerOrAdmin,
    canManageTargets: isManagerOrAdmin,
    canViewDashboard: isManagerOrAdmin,
  }
}