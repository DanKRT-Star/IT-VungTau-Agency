import type { UserRole } from './auth'

export interface AuditActor {
  _id: string
  displayName: string
  username: string
  role: UserRole
}

export interface AuditLog {
  _id: string
  actorId: AuditActor | string | null
  action: string
  targetType: string
  targetId: string | null
  targetName?: string
  outcome: 'success' | 'failure'
  occurredAt: string
  summary?: string
  reason?: string
  details: Record<string, unknown> | null
  request?: {
    ip?: string
    userAgent?: string
  }
}

export interface AuditLogFilters {
  page: number
  pageSize: number
  q?: string
  action?: string
  targetType?: string
  outcome?: 'success' | 'failure'
  actorId?: string
  from?: string
  to?: string
}

export interface AuditLogPagination {
  page: number
  pageSize: number
  total: number
  totalPages: number
}
