import { Link, useNavigate } from 'react-router-dom'
import type { PackageUsageFilter, UsageRow } from '../../utils/packageDetail'
import { formatDate, formatVND } from '../../utils/format'
import { Badge, type BadgeTone } from '../ui/Badge'
import { DataTable, Td, Tr } from '../ui/DataTable'

const ITEM_STATUS_LABEL: Record<string, string> = {
  PENDING_PAYMENT: 'Chờ thanh toán',
  ACTIVE: 'Đang chạy',
  EXPIRING_SOON: 'Sắp hết hạn',
  EXPIRED: 'Đã hết hạn',
  RENEWED: 'Đã gia hạn',
  CANCELLED: 'Đã hủy',
}

const ITEM_STATUS_TONE: Record<string, BadgeTone> = {
  PENDING_PAYMENT: 'warning',
  ACTIVE: 'success',
  EXPIRING_SOON: 'warning',
  EXPIRED: 'danger',
  RENEWED: 'brand',
  CANCELLED: 'neutral',
}

interface Props {
  rows: UsageRow[]
  visibleRows: UsageRow[]
  filter: PackageUsageFilter
  runningCount: number
  unitText: string
  onFilterChange: (filter: PackageUsageFilter) => void
}

export function ServicePackageUsageTable({
  rows,
  visibleRows,
  filter,
  runningCount,
  unitText,
  onFilterChange,
}: Props) {
  const navigate = useNavigate()

  return (
    <div className="card-hover-frame rounded-2xl border border-line bg-surface/80 p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-fg">Dự án sử dụng gói này</h2>
        <div className="flex gap-1 rounded-full border border-line bg-subtle/70 p-1 text-xs">
          {(
            [
              ['running', `Đang sử dụng (${runningCount})`],
              ['all', `Tất cả (${rows.length})`],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => onFilterChange(value)}
              className={`rounded-full px-3 py-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-success ${
                filter === value
                  ? 'border border-success/40 bg-success/15 font-medium text-success'
                  : 'text-fg-soft hover:bg-surface hover:text-fg'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {visibleRows.length === 0 ? (
        <p className="py-8 text-center text-xs text-fg-muted">
          {rows.length === 0
            ? 'Chưa có dự án nào sử dụng gói này.'
            : 'Hiện không có dự án nào đang sử dụng gói này. Chọn "Tất cả" để xem các dự án cũ.'}
        </p>
      ) : (
        <DataTable
          columns={[
            { label: 'Dự án' },
            { label: 'Khách hàng' },
            { label: 'Thời lượng' },
            { label: 'Ngày bắt đầu' },
            { label: 'Ngày hết hạn' },
            { label: 'Trạng thái' },
            { label: 'Doanh thu', align: 'right' },
          ]}
        >
          {visibleRows.map((r) => {
            const status = r.item.status || 'ACTIVE'
            const days = r.daysRemaining
            const daysClass =
              days === null
                ? 'text-fg-muted'
                : days <= 0
                  ? 'font-semibold text-danger'
                  : days <= 30
                    ? 'font-semibold text-warning'
                    : 'text-fg-muted'

            return (
              <Tr
                key={r.key}
                onClick={() => navigate(`/projects/${r.project._id}`)}
                className="cursor-pointer"
              >
                <Td>
                  <Link
                    to={`/projects/${r.project._id}`}
                    onClick={(e) => e.stopPropagation()}
                    className="font-medium text-fg transition-colors hover:text-success hover:underline"
                  >
                    {r.project.projectName}
                  </Link>
                  <div className="text-[11px] text-fg-muted">Dự án: {r.project.status}</div>
                </Td>
                <Td className="text-fg-soft">
                  {r.customerId ? (
                    <Link
                      to={`/customers/${r.customerId}`}
                      onClick={(e) => e.stopPropagation()}
                      className="transition-colors hover:text-success hover:underline"
                    >
                      {r.customerName}
                    </Link>
                  ) : (
                    r.customerName
                  )}
                </Td>
                <Td className="text-fg-soft tabular-nums">
                  <div>
                    {r.totalDuration} {unitText}
                  </div>
                  {r.renewalCount > 0 && (
                    <div className="text-[11px] text-fg-muted">
                      Gốc {r.item.duration} + gia hạn {r.renewalCount} lần
                    </div>
                  )}
                </Td>
                <Td className="text-fg-soft tabular-nums">{formatDate(r.item.startDate)}</Td>
                <Td className="tabular-nums">
                  <div className="font-medium text-fg">{formatDate(r.item.endDate)}</div>
                  {r.isRunning && days !== null && (
                    <div className={`text-[11px] ${daysClass}`}>
                      {days > 0
                        ? `Còn ${days} ngày`
                        : days === 0
                          ? 'Hết hạn hôm nay'
                          : `Quá hạn ${Math.abs(days)} ngày`}
                    </div>
                  )}
                </Td>
                <Td>
                  <div className="flex flex-col items-start gap-1">
                    <Badge tone={ITEM_STATUS_TONE[status] ?? 'neutral'}>
                      {ITEM_STATUS_LABEL[status] || status}
                    </Badge>
                    {r.item.cancelAtEnd && r.isRunning && (
                      <Badge tone="warning">Sẽ hủy khi hết hạn</Badge>
                    )}
                  </div>
                </Td>
                <Td align="right" className="font-semibold text-success tabular-nums">
                  {formatVND(r.revenue)}
                </Td>
              </Tr>
            )
          })}
        </DataTable>
      )}
    </div>
  )
}