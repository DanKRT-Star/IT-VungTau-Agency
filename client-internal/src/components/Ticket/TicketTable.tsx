import type { TicketItem } from '../../types/ticket'
import { formatTimestamp } from '../../utils/format'
import { getRoleLabel } from '../../utils/roleLabel'
import { Badge } from '../ui/Badge'
import {
  DataTable,
  RowActions,
  RowButton,
  TableEmptyRow,
  TableLoadingRow,
  Td,
  Tr,
  type TableColumn,
} from '../ui/DataTable'
import { TicketStatusBadge, TicketTypeBadge } from './TicketStatusBadge'

interface Props {
  tickets: TicketItem[]
  loading: boolean
  emptyMessage: string
  startIndex?: number
}

const renderCreator = (ticket: TicketItem) => {
  if (ticket.createdByType === 'user') {
    const name = ticket.createdByUser?.displayName || 'Nhân viên'
    const role = ticket.createdByUser?.role ? ` (${getRoleLabel(ticket.createdByUser.role)})` : ''
    return (
      <div className="space-y-0.5">
        <Badge tone="info" rounded="md" size="sm">
          Tạo hộ khách
        </Badge>
        <div className="text-xs text-fg-soft">
          {name}
          {role}
        </div>
      </div>
    )
  }
  return (
    <Badge tone="neutral" rounded="md" size="sm">
      Khách tự gửi
    </Badge>
  )
}

export function TicketTable({ tickets, loading, emptyMessage, startIndex = 1 }: Props) {
  const columns: TableColumn[] = [
    { label: 'Ticket' },
    { label: 'Khách hàng / Dự án' },
    { label: 'Người tạo' },
    { label: 'Trạng thái' },
    { label: 'Hoạt động gần nhất' },
    { label: 'Thao tác', align: 'right' },
  ]

  return (
    <div className="space-y-3">
      {/* Mobile View */}
      <div className="space-y-3 md:hidden">
        {tickets.length === 0 ? (
          <div className="surface p-4 text-sm text-fg-muted">
            {loading ? 'Đang tải ticket...' : emptyMessage}
          </div>
        ) : (
          tickets.map((t) => {
            const ts = formatTimestamp(t.lastActivityAt || t.createdAt)
            return (
              <div key={t._id} className="surface space-y-2.5 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-mono text-fg-muted">{t.ticketNumber}</div>
                    <p className="truncate font-semibold text-fg">{t.title}</p>
                  </div>
                  <TicketStatusBadge status={t.status} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <TicketTypeBadge type={t.type} />
                  {renderCreator(t)}
                </div>
                <div className="text-xs text-fg-soft">
                  Khách: <strong className="text-fg">{t.customer?.fullName || '-'}</strong>
                  {t.project && <> · Dự án: {t.project.projectName}</>}
                </div>
                <div className="flex items-center justify-between border-t border-line pt-2 text-xs text-fg-muted">
                  <span>
                    {ts.date} {ts.time}
                  </span>
                  <RowButton kind="detail" to={`/tickets/${t._id}`}>
                    Chi tiết
                  </RowButton>
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Desktop View */}
      <div className="hidden md:block">
        <DataTable minWidth="min-w-220" columns={columns} startIndex={startIndex}>
          {tickets.length === 0 ? (
            loading ? (
              <TableLoadingRow colSpan={columns.length} label="Đang tải danh sách ticket" />
            ) : (
              <TableEmptyRow colSpan={columns.length}>{emptyMessage}</TableEmptyRow>
            )
          ) : (
            tickets.map((t, index) => {
              const ts = formatTimestamp(t.lastActivityAt || t.createdAt)
              return (
                <Tr key={t._id} index={index}>
                  <Td>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-fg-muted">{t.ticketNumber}</span>
                        <TicketTypeBadge type={t.type} />
                      </div>
                      <div className="max-w-xs truncate font-medium text-fg">{t.title}</div>
                    </div>
                  </Td>
                  <Td>
                    <div className="space-y-0.5 text-xs">
                      <div className="font-medium text-fg">{t.customer?.fullName || '-'}</div>
                      {t.project && <div className="text-fg-muted">Dự án: {t.project.projectName}</div>}
                    </div>
                  </Td>
                  <Td>{renderCreator(t)}</Td>
                  <Td>
                    <TicketStatusBadge status={t.status} />
                  </Td>
                  <Td>
                    <div className="text-xs text-fg-soft tabular-nums">
                      <div>{ts.date}</div>
                      <div className="text-fg-muted">{ts.time}</div>
                    </div>
                  </Td>
                  <Td align="right">
                    <RowActions>
                      <RowButton kind="detail" to={`/tickets/${t._id}`}>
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
    </div>
  )
}
