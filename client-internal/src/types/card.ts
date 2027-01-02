import type { WorkspaceMemberRole } from './workspace'

export type ProjectBoardRole = 'ADMIN' | 'LEAD' | 'MEMBER'

export interface CardUserSummary {
  _id: string
  displayName?: string
  username: string
  role?: string
}

export interface CardTaskItem {
  _id: string
  title: string
  isDone: boolean
  assignee: CardUserSummary | null
  createdBy: CardUserSummary | null
  completedAt: string | null
  completedBy?: string | null
  createdAt?: string
}

export interface CardProgress {
  total: number
  completed: number
  percentage: number
}

export interface BoardCardItem {
  _id: string
  workspaceId: string
  boardId: string
  columnId: string
  title: string
  description: string
  deadline: string | null
  // Ước lượng khối lượng (giờ); null = chưa ước lượng
  estimate: number | null
  // Thời điểm thẻ vào cột hoàn thành; null nếu chưa xong
  completedAt: string | null
  // Cờ thẻ từng hoàn thành trước khi bị rời khỏi cột done (chỉ Admin được sửa deadline/ước lượng)
  hasPreviousCompletion?: boolean
  order: number
  assignees: CardUserSummary[]
  tasks: CardTaskItem[]
  progress: CardProgress
  commentCount?: number
  createdBy: CardUserSummary | null
  createdAt?: string
  updatedAt?: string
}

export interface CardCommentItem {
  _id: string
  cardId: string
  author: CardUserSummary | null
  authorProjectRole: ProjectBoardRole
  content: string
  createdAt: string
  updatedAt?: string
}

export interface ProjectMemberOption {
  userId: string
  displayName?: string
  username: string
  // VIEWER: chỉ xem, không được gán vào thẻ / task
  role: WorkspaceMemberRole
}
