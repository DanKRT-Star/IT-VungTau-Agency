import type { AuthUser } from '../types/auth'
import type { Project, ProjectServiceItem } from '../types/project'
import { hasPermission, PERM } from './permissions'

// leadId có thể là chuỗi id hoặc object đã populate (backend populate('leadId'))
const getLeadId = (leadId: Project['leadId']) =>
  typeof leadId === 'object' && leadId ? leadId._id : (leadId ?? null)

const UNEXPIRED_ITEM_STATUSES = new Set(['ACTIVE', 'EXPIRING_SOON'])

export const isServiceItemUnexpired = (
  item: ProjectServiceItem,
  nowMs: number = Date.now()
): boolean => {
  const status = item.status ?? 'ACTIVE'
  if (!UNEXPIRED_ITEM_STATUSES.has(status)) return false
  if (!item.endDate) return true
  const endMs = new Date(item.endDate).getTime()
  return !Number.isNaN(endMs) && endMs > nowMs
}

export const getDeleteProjectBlockReason = (
  project: Project,
  nowMs: number = Date.now()
): string | null => {
  const isActive = project.status === 'ACTIVE'
  const hasUnexpiredItem = (project.serviceItems || []).some((item) =>
    isServiceItemUnexpired(item, nowMs)
  )
  if (isActive && hasUnexpiredItem) {
    return 'Không thể xóa dự án đang hoạt động và vẫn còn gói dịch vụ chưa hết hạn'
  }
  if (isActive) {
    return 'Không thể xóa dự án đang ở trạng thái hoạt động'
  }
  if (hasUnexpiredItem) {
    return 'Không thể xóa dự án khi vẫn còn gói dịch vụ chưa hết hạn'
  }
  return null
}

// Khớp với phân quyền ở backend (utils/projectAccess.js & projectController.deleteProject), theo QUYỀN chứ không theo role:
//   project.view_all : thấy mọi dự án + tài chính
//   là Lead dự án    : thấy tài chính dự án mình phụ trách
//   sửa / gia hạn / hủy gói : cần project.manage VÀ (project.view_all hoặc là Lead dự án đó)
//   xóa              : cần project.delete (và dự án không ACTIVE, không còn gói chưa hết hạn)
//   mở lại dự án đã hoàn thành / hủy : cần project.reopen
export const getProjectPermissions = (
  project: Project,
  user: AuthUser | null,
  nowMs: number = Date.now()
) => {
  const leadId = getLeadId(project.leadId)
  const isLead = !!user && !!leadId && leadId === user._id
  const canViewAll = hasPermission(user, PERM.projectViewAll)
  const canSeeFinance = canViewAll || isLead
  const canEdit = hasPermission(user, PERM.projectManage) && canSeeFinance
  const canDelete = hasPermission(user, PERM.projectDelete)
  const canReopen = hasPermission(user, PERM.projectReopen)
  const deleteBlockReason = canDelete ? getDeleteProjectBlockReason(project, nowMs) : null

  return {
    isLead,
    canViewAll,
    canSeeFinance,
    canEdit,
    canDelete,
    canReopen,
    deleteBlockReason,
  }
}
