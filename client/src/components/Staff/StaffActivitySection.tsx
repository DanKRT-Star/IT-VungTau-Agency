import { Clock3 } from 'lucide-react'
import type { AuditLog, AuditLogPagination } from '../../types/auditLog'
import { AUDIT_ACTION_LABELS, formatAuditTimestamp } from '../../utils/auditLog'
import { Badge } from '../ui/Badge'
import { DataTable, TableEmptyRow, TableLoadingRow, Td, Tr } from '../ui/DataTable'

interface Props {
  auditLogs: AuditLog[]
  pagination: AuditLogPagination | null
  loading: boolean
  page: number
  onPageChange: (nextPage: number) => void
}

export function StaffActivitySection({
  auditLogs,
  pagination,
  loading,
  page,
  onPageChange,
}: Props) {
  return (
    <section className="surface space-y-4 p-5">
      <div className="flex items-center gap-2">
        <Clock3 className="size-4 text-rev" />
        <h2 className="text-base font-semibold text-mist-100">Lịch sử hoạt động</h2>
      </div>

      <DataTable
        minWidth="min-w-180"
        columns={[
          { label: 'Thời gian' },
          { label: 'Hoạt động' },
          { label: 'Chi tiết' },
          { label: 'Kết quả' },
        ]}
      >
        {loading ? (
          <TableLoadingRow colSpan={4} label="Đang tải lịch sử hoạt động" />
        ) : auditLogs.length === 0 ? (
          <TableEmptyRow colSpan={4}>Chưa có lịch sử hoạt động.</TableEmptyRow>
        ) : (
          auditLogs.map((log, idx) => {
            const timestamp = formatAuditTimestamp(log.occurredAt)
            return (
              <Tr key={log._id} index={idx}>
                <Td className="whitespace-nowrap">
                  <span className="block text-mist-300">{timestamp.date}</span>
                  <span className="mt-1 block text-xs text-mist-400">{timestamp.time}</span>
                </Td>
                <Td className="font-medium text-mist-100">
                  {AUDIT_ACTION_LABELS[log.action] || log.action}
                </Td>
                <Td className="text-mist-300">
                  {log.summary || log.targetName || log.targetType}
                </Td>
                <Td>
                  <Badge tone={log.outcome === 'success' ? 'success' : 'danger'}>
                    {log.outcome === 'success' ? 'Thành công' : 'Thất bại'}
                  </Badge>
                </Td>
              </Tr>
            )
          })
        )}
      </DataTable>

      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-end gap-3 text-sm text-mist-400">
          <button
            type="button"
            onClick={() => onPageChange(Math.max(1, page - 1))}
            disabled={loading || page <= 1}
            className="btn btn-ghost"
          >
            Trước
          </button>
          <span>
            Trang {pagination.page} / {pagination.totalPages}
          </span>
          <button
            type="button"
            onClick={() => onPageChange(Math.min(pagination.totalPages, page + 1))}
            disabled={loading || page >= pagination.totalPages}
            className="btn btn-ghost"
          >
            Sau
          </button>
        </div>
      )}
    </section>
  )
}