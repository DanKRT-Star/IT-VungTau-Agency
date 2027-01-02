export type TargetFrequency = 'WEEKLY' | 'MONTHLY'
export type TargetCategory = 'CONTENT' | 'VIDEO' | 'SOCIAL' | 'SEO' | 'OTHER'

export interface TargetAssigneeUser {
  _id: string
  displayName?: string
  username?: string
  role?: string
}

export interface TargetLogItem {
  _id: string
  targetId: string
  periodKey: string
  quantity: number
  proofUrl: string
  note: string
  submittedBy: TargetAssigneeUser | null
  createdAt: string
  updatedAt?: string
}

export interface RecurringTargetItem {
  _id: string
  title: string
  category: TargetCategory
  frequency: TargetFrequency
  targetCount: number
  unitLabel: string
  completedCount: number
  percentage: number
  isCompleted: boolean
  periodKey: string
  startDate?: string
  endDate?: string | null
  isActive: boolean
  assignees: TargetAssigneeUser[]
  createdBy?: TargetAssigneeUser | null
  logs: TargetLogItem[]
  createdAt?: string
  updatedAt?: string
}

export interface TargetListResponse {
  frequency: TargetFrequency
  periodKey: string
  items: RecurringTargetItem[]
}

export interface CreateRecurringTargetPayload {
  title: string
  category?: TargetCategory
  frequency: TargetFrequency
  targetCount: number
  unitLabel?: string
  assignees: string[]
  startDate?: string | null
  endDate?: string | null
}

export interface CreateTargetLogPayload {
  quantity: number
  proofUrl?: string
  note?: string
  periodKey?: string
}

export interface UpdateRecurringTargetPayload {
  title?: string
  category?: TargetCategory
  targetCount?: number
  unitLabel?: string
  assignees?: string[]
  endDate?: string | null
}