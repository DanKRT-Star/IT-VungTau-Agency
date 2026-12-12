import type { ProjectMemberOption } from "./card"
import type { Project } from "./project"
import type { WorkspaceRole } from "./workspace"

export interface BoardColumn {
  _id: string
  name: string
  order: number
  // Cột hoàn thành: task nằm ở đây được tính là xong
  isDone: boolean
}

// Thông tin dự án + quyền của người đang xem, chỉ có ở GET /projects/:id/board
export interface BoardProjectMeta {
  projectName: string
  projectStatus: Project['status']
  // Hạn bàn giao dự kiến (ISO) hoặc null nếu chưa đặt
  deadline: string | null
  customerName: string
  lead: { _id: string; displayName: string; username: string } | null
  memberCount: number
  myRole: WorkspaceRole
  // Được thêm/sửa/xóa/sắp xếp cột và tạo thẻ (admin hoặc PM phụ trách)
  canManage: boolean
}

export interface Board {
  _id: string
  projectId: string
  members?: ProjectMemberOption[]
  project?: BoardProjectMeta
  columns: BoardColumn[]
  createdAt?: string
  updatedAt?: string
}