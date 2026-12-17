import type { PaginationMeta } from '../../types/pagination'

interface PaginationBarProps {
  pagination: PaginationMeta
  loading?: boolean
  itemLabel?: string
  onPageChange: (page: number) => void
}

export function PaginationBar({
  pagination,
  loading = false,
  itemLabel = 'mục',
  onPageChange,
}: PaginationBarProps) {
  const totalPages = Math.max(pagination.totalPages, 1)
  const start = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1
  const end = Math.min(pagination.page * pagination.pageSize, pagination.total)

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-mist-400">
      <span className="tabular-nums">
        {pagination.total === 0
          ? 'Không có kết quả'
          : `${start}–${end} / ${pagination.total} ${itemLabel}`}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onPageChange(pagination.page - 1)}
          disabled={loading || pagination.page <= 1}
          className="btn btn-ghost text-sm"
        >
          Trước
        </button>
        <span className="px-2 tabular-nums text-mist-300">
          Trang {pagination.page} / {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(pagination.page + 1)}
          disabled={loading || pagination.page >= pagination.totalPages}
          className="btn btn-ghost text-sm"
        >
          Sau
        </button>
      </div>
    </div>
  )
}
