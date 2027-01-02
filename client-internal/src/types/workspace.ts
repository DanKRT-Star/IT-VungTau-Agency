import type { AuthUser } from './auth'
import type { BoardColumn } from './board'
import type { Project } from './project'

export type WorkspaceRole = 'ADMIN' | 'LEAD' | 'MEMBER' | 'VIEWER'
export type WorkspaceMemberRole = 'LEAD' | 'MEMBER' | 'VIEWER'

export interface WorkspaceLinkedProject {
  _id: string
  projectName: string
  status: Project['status']
  deadline: string | null
  customerName: string
}

export interface WorkspaceLead {
  _id: string
  displayName: string
  username: string
}

// Thành viên tóm tắt đi kèm GET /workspace/:id và GET /workspace/:id/board
export interface WorkspaceMemberSummary {
  memberId: string
  userId: string
  displayName?: string
  username: string
  role: WorkspaceMemberRole
}

// Thành viên chi tiết trả về từ GET/POST/PATCH/DELETE /workspace/:id/members và GET /projects/:id
export interface WorkspaceMemberItem {
  _id: string
  role: WorkspaceMemberRole
  createdAt?: string
  user:
    | Pick<AuthUser, '_id' | 'displayName' | 'username' | 'email' | 'role' | 'isActive' | 'permissions'>
    | string
    | null
}

// Thông tin workspace + dự án liên kết (nếu có) + quyền của người xem
export interface WorkspaceMeta {
  _id: string
  name: string
  description: string
  project: WorkspaceLinkedProject | null
  lead: WorkspaceLead | null
  memberCount: number
  myRole: WorkspaceRole
  canManage: boolean
  createdAt?: string
  updatedAt?: string
  members?: WorkspaceMemberSummary[]
}

// Một card ở trang Workspace: từ GET /workspace
export interface WorkspaceBoard {
  _id: string // id của Workspace
  boardId: string | null
  name: string
  description: string
  project: WorkspaceLinkedProject | null
  lead: WorkspaceLead | null
  memberCount: number
  myRole: WorkspaceRole
  // Được quản lý workspace / bảng công việc (admin hoặc PM là lead của workspace)
  canManage: boolean
  columns: BoardColumn[]
  createdAt?: string
  updatedAt: string | null
}

export interface WorkspaceCreatePayload {
  name: string
  description?: string
  projectId?: string
  leadId?: string
}

export interface WorkspaceUpdatePayload {
  name?: string
  description?: string
}

export interface BulkAddMembersResult {
  members: WorkspaceMemberItem[]
  addedCount: number
  skipped: { userId: string; reason: string }[]
}