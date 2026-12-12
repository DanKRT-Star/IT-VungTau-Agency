import type { BoardColumn } from './board'
import type { Project } from './project'

export type WorkspaceRole = 'ADMIN' | 'LEAD' | 'MEMBER' | 'VIEWER'

// Một card ở trang Workspace: bảng của một dự án + thông tin tối thiểu của dự án.
// Backend không trả giá hay tài chính cho API này.
export interface WorkspaceBoard {
  _id: string | null // id của Board
  projectId: string
  projectName: string
  projectStatus: Project['status']
  customerName: string
  lead: { _id: string; displayName: string; username: string } | null
  memberCount: number
  myRole: WorkspaceRole
  // Được thêm/sửa/xóa/sắp xếp cột (admin hoặc lead của dự án)
  canManage: boolean
  columns: BoardColumn[]
  updatedAt: string | null
}