export interface PaginationMeta {
  page: number
  pageSize: number
  total: number
  totalPages: number
}

export interface PaginatedResponse<T> {
  data: T[]
  pagination: PaginationMeta
}

export interface BulkDeleteFailure {
  id: string
  name: string
  reason: string
}

export interface BulkDeleteResult {
  deletedIds: string[]
  failed: BulkDeleteFailure[]
  deletedCount: number
  failedCount: number
}

export const DEFAULT_PAGE_SIZE = 20
export const WORKSPACE_PAGE_SIZE = 12

export const createInitialPagination = (pageSize = DEFAULT_PAGE_SIZE): PaginationMeta => ({
  page: 1,
  pageSize,
  total: 0,
  totalPages: 0,
})
