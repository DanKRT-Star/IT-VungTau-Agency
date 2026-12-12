import type { AuthUser } from '../types/auth'
import type { Project } from '../types/project'

// leadId có thể là chuỗi id hoặc object đã populate (backend populate('leadId'))
const getLeadId = (leadId: Project['leadId']) =>
  typeof leadId === 'object' && leadId ? leadId._id : (leadId ?? null)

// Khớp với phân quyền ở backend (utils/projectAccess.js):
//   admin           : thấy và làm mọi thứ
//   PM là lead      : thấy tài chính, được sửa, gia hạn, hủy gói, quản lý thành viên
//   người được mời  : chỉ xem thông tin công việc, không có giá/tài chính
// Backend vẫn là nơi quyết định cuối cùng; đây chỉ để ẩn/hiện giao diện cho phù hợp.
export const getProjectPermissions = (project: Project, user: AuthUser | null) => {
  const isAdmin = user?.role === 'admin'
  const leadId = getLeadId(project.leadId)
  const isLead = !!user && !!leadId && leadId === user._id
  const canSeeFinance = isAdmin || isLead

  return {
    isAdmin,
    isLead,
    canSeeFinance,
    canEdit: canSeeFinance,
    canDelete: isAdmin,
  }
}