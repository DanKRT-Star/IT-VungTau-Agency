import type { CSSProperties } from 'react'
import type { Project } from '../types/project'
import type { WorkspaceRole } from '../types/workspace'
import { PROJECT_STATUS } from './serviceItem'

// Khớp MAX_COLUMNS ở backend (utils/Board.js)
export const MAX_BOARD_COLUMNS = 12

export const ROLE_LABEL: Record<WorkspaceRole, string> = {
  ADMIN: 'Quản trị',
  LEAD: 'Phụ trách',
  MEMBER: 'Thành viên',
  VIEWER: 'Chỉ xem',
}

export const ROLE_STYLE: Record<WorkspaceRole, string> = {
  ADMIN: 'bg-violet-500/15 text-violet-300',
  LEAD: 'bg-sky-500/15 text-sky-300',
  MEMBER: 'bg-emerald-500/15 text-emerald-300',
  VIEWER: 'bg-ink-700 text-mist-300',
}

export const PROJECT_STATUS_LABEL: Record<Project['status'], string> = {
  DRAFT: PROJECT_STATUS.DRAFT.label,
  ACTIVE: PROJECT_STATUS.ACTIVE.label,
  PAUSED: PROJECT_STATUS.PAUSED.label,
  COMPLETED: PROJECT_STATUS.COMPLETED.label,
  CANCELLED: PROJECT_STATUS.CANCELLED.label,
}

export const PROJECT_STATUS_STYLE: Record<Project['status'], string> = {
  DRAFT: PROJECT_STATUS.DRAFT.className,
  ACTIVE: PROJECT_STATUS.ACTIVE.className,
  PAUSED: PROJECT_STATUS.PAUSED.className,
  COMPLETED: PROJECT_STATUS.COMPLETED.className,
  CANCELLED: PROJECT_STATUS.CANCELLED.className,
}

// Khớp STATUS_TRANSITIONS ở backend (projectController.updateProjectStatus).
// Từ Hoàn thành / Đã hủy chỉ admin được mở lại về Đang hoạt động.
export const PROJECT_STATUS_TRANSITIONS: Record<Project['status'], Project['status'][]> = {
  DRAFT: ['ACTIVE', 'CANCELLED'],
  ACTIVE: ['PAUSED', 'COMPLETED', 'CANCELLED'],
  PAUSED: ['ACTIVE', 'CANCELLED'],
  COMPLETED: ['ACTIVE'],
  CANCELLED: ['ACTIVE'],
}

// Chuyển sang các trạng thái này (hoặc mở lại dự án) bắt buộc nhập lý do
export const PROJECT_STATUS_REASON_REQUIRED: Project['status'][] = ['PAUSED', 'CANCELLED']

// --i dùng để so le animation thẻ (cùng cách với các trang khác)
export const idx = (i: number) => ({ '--i': Math.min(i, 10) }) as CSSProperties