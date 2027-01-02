import type { WorkspaceMemberSummary, WorkspaceMeta } from './workspace'

export interface BoardColumn {
  _id: string
  name: string
  order: number
  // Cột hoàn thành: task nằm ở đây được tính là xong
  isDone: boolean
}

export interface Board {
  _id: string
  workspaceId: string
  members?: WorkspaceMemberSummary[]
  workspace?: WorkspaceMeta
  columns: BoardColumn[]
  createdAt?: string
  updatedAt?: string
}
