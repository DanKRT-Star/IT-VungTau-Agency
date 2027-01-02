import type { AuthUser, PermissionKey } from '../types/auth'

// Khóa quyền dùng trong frontend. Khớp utils/permissions.js ở backend (PERMISSION_GROUPS).
// Danh mục đầy đủ (nhãn, nhóm, mẫu role) vẫn lấy từ GET /auth/permissions khi vẽ form cấp quyền.
export const PERM = {
  staffView: 'staff.view',
  staffManage: 'staff.manage',
  staffResetPassword: 'staff.reset_password',
  kpiViewAll: 'kpi.view_all',
  presenceViewAll: 'presence.view_all',
  presenceTrack: 'presence.track',
  kpiViewOwn: 'kpi.view_own',
  customerView: 'customer.view',
  customerManage: 'customer.manage',
  customerDelete: 'customer.delete',
  customerViewAll: 'customer.view_all',
  customerAccountManage: 'customer.account_manage',
  projectView: 'project.view',
  projectCreate: 'project.create',
  projectManage: 'project.manage',
  projectDelete: 'project.delete',
  projectReopen: 'project.reopen',
  projectRunReminders: 'project.run_reminders',
  projectViewAll: 'project.view_all',
  projectAssignLead: 'project.assign_lead',
  projectLead: 'project.lead',
  workspaceManage: 'workspace.manage',
  workspaceAccessAll: 'workspace.access_all',
  targetManage: 'target.manage',
  serviceView: 'service.view',
  serviceManage: 'service.manage',
  serviceDelete: 'service.delete',
  vendorView: 'vendor.view',
  vendorManage: 'vendor.manage',
  vendorDelete: 'vendor.delete',
  supporterView: 'supporter.view',
  supporterManage: 'supporter.manage',
  supporterDelete: 'supporter.delete',
  invoiceView: 'invoice.view',
  invoiceUpdatePayment: 'invoice.update_payment',
  statsView: 'stats.view',
  financeViewAll: 'finance.view_all',
  ticketView: 'ticket.view',
  ticketCreate: 'ticket.create',
  ticketManage: 'ticket.manage',
  ticketApproveService: 'ticket.approve_service',
  ticketApproveProfile: 'ticket.approve_profile',
  ticketViewAll: 'ticket.view_all',
  auditView: 'audit.view',
} as const satisfies Record<string, PermissionKey>

type MaybePermissionHolder = Pick<AuthUser, 'permissions'> | null | undefined

export const hasPermission = (user: MaybePermissionHolder, key: PermissionKey): boolean =>
  !!user?.permissions?.includes(key)

/** Có đủ MỌI quyền trong danh sách (danh sách rỗng = luôn true) */
export const hasAllPermissions = (
  user: MaybePermissionHolder,
  keys: readonly PermissionKey[]
): boolean => keys.every((key) => hasPermission(user, key))

/** Có ÍT NHẤT MỘT quyền trong danh sách */
export const hasAnyPermission = (
  user: MaybePermissionHolder,
  keys: readonly PermissionKey[]
): boolean => keys.some((key) => hasPermission(user, key))

// ── Quy tắc an toàn khi cấp quyền (khớp utils/permissions.js ở backend; backend vẫn là nơi quyết định cuối) ──

/** Quyền mà người này được phép cấp cho người khác. null = được cấp mọi quyền (admin) */
export const getGrantablePermissions = (actor: AuthUser | null): ReadonlySet<PermissionKey> | null => {
  if (!actor) return new Set()
  if (actor.role === 'admin') return null
  return new Set(actor.permissions ?? [])
}

/**
 * Có được sửa / vô hiệu hóa tài khoản `target` không:
 * - không đụng tới admin (trừ khi mình là admin)
 * - không sửa chính mình
 * - quyền của target không được vượt quá quyền của mình
 */
export const canManageStaffAccount = (
  actor: AuthUser | null,
  target: Pick<AuthUser, '_id' | 'role' | 'permissions'>
): boolean => {
  if (!actor) return false
  if (actor._id === target._id) return false
  if (actor.role === 'admin') return true
  if (target.role === 'admin') return false
  // Chưa có danh sách quyền (tài khoản cũ chưa backfill): để backend quyết định
  if (!target.permissions) return true
  const mine = new Set(actor.permissions ?? [])
  return target.permissions.every((key) => mine.has(key))
}
