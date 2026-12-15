import type { AuditLog, AuditLogPagination } from '../../types/auditLog'
import { AUDIT_ACTION_LABELS, formatAuditTimestamp } from '../../utils/auditLog'
import {
  TARGET_LABELS,
  formatAuditActor,
  formatAuditTargetName,
  getAuditActionTone,
} from '../../utils/auditLogFormat'
import { formatTimestamp } from '../../utils/format'

import { Badge } from '../ui/Badge'
import {
  DataTable,
  RowActions,
  RowButton,
  TableEmptyRow,
  TableLoadingRow,
  Td,
  Tr,
} from '../ui/DataTable'

interface Props {
  logs: AuditLog[]
  pagination: AuditLogPagination
  loading: boolean
  onSelectLog: (log: AuditLog) => void
  onPageChange: (page: number) => void
}

export function AuditLogTable({
  logs,
  pagination,
  loading,
  onSelectLog,
  onPageChange,
}: Props) {
  return (
    <div className="space-y-4">
      {/* Mobile Activity Feed View */}
      <div className="space-y-2.5 md:hidden">
        {loading ? (
          <div className="rounded-xl text-sm text-mist-400">
            Đang tải nhật ký...
          </div>
        ) : logs.length === 0 ? (
          <div className="rounded-xl p-4 text-sm text-mist-400">
            Chưa có nhật ký phù hợp.
          </div>
        ) : (
          logs.map((log) => {
            const timestamp = formatTimestamp(log.occurredAt)
            const targetLabel = formatAuditTargetName(log)
            const targetType = TARGET_LABELS[log.targetType] || log.targetType

            return (
              <div
                key={log._id}
                onClick={() => onSelectLog(log)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onSelectLog(log)
                  }
                }}
                className="space-y-2 rounded-xl surface p-3.5 text-left"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 shrink-0 rounded-full ${getAuditActionTone(log.action)}`}
                    />
                    <span className="truncate font-medium text-mist-100">
                      {AUDIT_ACTION_LABELS[log.action] || log.action}
                    </span>
                  </div>
                  <Badge tone={log.outcome === 'success' ? 'success' : 'danger'}>
                    {log.outcome === 'success' ? 'Thành công' : 'Thất bại'}
                  </Badge>
                </div>

                <p className="truncate pl-4 text-xs text-mist-300">
                  <span className="text-mist-400">{targetType}: </span>
                  {targetLabel}
                </p>

                <div className="flex items-center justify-between gap-2 border-t border-mist-800/60 pt-2 pl-4 text-xs text-mist-400">
                  <span className="truncate text-mist-300">{formatAuditActor(log.actorId)}</span>
                  <span className="shrink-0 tabular-nums">
                    {timestamp.time} · {timestamp.date}
                  </span>
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Desktop Table View */}
      <div className="hidden md:block">
        <DataTable
          minWidth="min-w-225"
          columns={[
            { label: 'Thời gian' },
            { label: 'Người thực hiện' },
            { label: 'Hành động' },
            { label: 'Đối tượng' },
            { label: 'Kết quả' },
            { label: 'Thao tác', align: 'center' },
          ]}
        >
          {loading ? (
            <TableLoadingRow colSpan={6} rows={6} label="Đang tải nhật ký" />
          ) : logs.length === 0 ? (
            <TableEmptyRow colSpan={6}>Chưa có nhật ký phù hợp.</TableEmptyRow>
          ) : (
            logs.map((log, i) => {
              const timestamp = formatAuditTimestamp(log.occurredAt)
              const targetLabel = formatAuditTargetName(log)
              return (
                <Tr key={log._id} index={i} className="align-top">
                  <Td className="whitespace-nowrap tabular-nums">
                    <span className="block text-mist-300">{timestamp.date}</span>
                    <span className="mt-1 block text-xs text-mist-400">{timestamp.time}</span>
                  </Td>
                  <Td>
                    <div className="font-medium text-mist-100">{formatAuditActor(log.actorId)}</div>
                    {typeof log.actorId === 'object' && log.actorId && (
                      <div className="text-xs text-mist-400">{log.actorId.role}</div>
                    )}
                  </Td>
                  <Td>
                    <div className="flex items-center gap-2 font-medium text-mist-100">
                      <span
                        aria-hidden="true"
                        className={`h-2 w-2 shrink-0 rounded-full ${getAuditActionTone(log.action)}`}
                      />
                      {AUDIT_ACTION_LABELS[log.action] || log.action}
                    </div>
                    {log.summary && (
                      <div className="mt-1 pl-4 text-xs text-mist-400">{log.summary}</div>
                    )}
                  </Td>
                  <Td className="text-mist-300">
                    <div className="font-medium">
                      {TARGET_LABELS[log.targetType] || log.targetType}
                    </div>
                    <div className="mt-1 text-mist-100">{targetLabel}</div>
                    {log.targetId && (
                      <div className="mt-1 font-mono text-xs text-mist-400">ID: {log.targetId}</div>
                    )}
                  </Td>
                  <Td>
                    <Badge tone={log.outcome === 'success' ? 'success' : 'danger'}>
                      {log.outcome === 'success' ? 'Thành công' : 'Thất bại'}
                    </Badge>
                  </Td>
                  <Td>
                    <RowActions>
                      <RowButton
                        kind="detail"
                        onClick={() => onSelectLog(log)}
                        aria-label={`Xem chi tiết nhật ký ${targetLabel}`}
                      >
                        Chi tiết
                      </RowButton>
                    </RowActions>
                  </Td>
                </Tr>
              )
            })
          )}
        </DataTable>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-mist-400">
        <span className="tabular-nums">
          {pagination.total === 0
            ? 'Không có kết quả'
            : `${(pagination.page - 1) * pagination.pageSize + 1}–${Math.min(
                pagination.page * pagination.pageSize,
                pagination.total
              )} / ${pagination.total} nhật ký`}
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
            Trang {pagination.page} / {Math.max(pagination.totalPages, 1)}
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
    </div>
  )
}