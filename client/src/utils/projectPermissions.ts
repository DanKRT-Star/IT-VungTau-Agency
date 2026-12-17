import type { AuthUser } from '../types/auth'
import type { Project, ProjectServiceItem } from '../types/project'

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

// Khớp với phân quyền ở backend (utils/projectAccess.js & projectController.deleteProject):
//   admin           : thấy và làm mọi thứ (chỉ xóa được khi không ACTIVE và không còn gói chưa hết hạn)
//   PM là lead      : thấy tài chính, được sửa, gia hạn, hủy gói
//   người được mời  : chỉ xem thông tin công việc, không có giá/tài chính
export const getProjectPermissions = (
  project: Project,
  user: AuthUser | null,
  nowMs: number = Date.now()
) => {
  const isAdmin = user?.role === 'admin'
  const leadId = getLeadId(project.leadId)
  const isLead = !!user && user.role === 'pm' && !!leadId && leadId === user._id
  const canSeeFinance = isAdmin || isLead
  const deleteBlockReason = isAdmin ? getDeleteProjectBlockReason(project, nowMs) : null

  return {
    isAdmin,
    isLead,
    canSeeFinance,
    canEdit: canSeeFinance,
    canDelete: isAdmin,
    deleteBlockReason,
  }
}
