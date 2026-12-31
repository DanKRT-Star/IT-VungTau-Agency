import { useState } from 'react'
import { Link } from 'react-router-dom'
import { formatDate } from '../../utils/format'
import { getCalendarRemainingDaysMeta } from '../../utils/date'
import { ITEM_STATUS } from '../../utils/serviceItem'
import { matchesSearch } from '../../utils/search'
import type { ServiceProjectRow, TldOption } from '../../utils/serviceProjects'
import { Reveal } from '../Animation/Reveal'
import { Badge } from '../ui/Badge'
import { ListToolbar } from '../ui/ListToolbar'
import { DataTable, TableEmptyRow, Td, Tr } from '../ui/DataTable'

interface Props {
  rows: ServiceProjectRow[]
  tlds: TldOption[]
  /** Dịch vụ tên miền: hiện thanh lọc theo đuôi miền */
  domainMode: boolean
}

export function ServiceProjectsTab({ rows, tlds, domainMode }: Props) {
  const [query, setQuery] = useState('')
  const [selectedTld, setSelectedTld] = useState('')

  const filteredRows = rows.filter((row) => {
    if (domainMode && selectedTld && row.tld !== selectedTld) return false
    return matchesSearch(
      query,
      row.projectName,
      row.customerName,
      row.packageName,
      row.vendorName
    )
  })

  return (
    <>
      <Reveal delay={40}>
        <ListToolbar
          query={query}
          onQueryChange={setQuery}
          placeholder={
            domainMode
              ? 'Tìm tên miền (tên dự án), khách hàng, gói miền hoặc nhà cung cấp...'
              : 'Tìm dự án, khách hàng, gói dịch vụ hoặc nhà cung cấp...'
          }
        >
          {domainMode && (
            <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
              Đuôi tên miền
              <select
                value={selectedTld}
                onChange={(e) => setSelectedTld(e.target.value)}
                className="field h-10 min-w-44"
              >
                <option value="">Tất cả ({rows.length})</option>
                {tlds.map(({ tld, count }) => (
                  <option key={tld} value={tld}>
                    {tld} ({count})
                  </option>
                ))}
              </select>
            </label>
          )}
        </ListToolbar>
      </Reveal>

      <Reveal delay={80}>
        {/* Mobile Card View */}
        <div className="space-y-3 md:hidden">
          {filteredRows.length === 0 ? (
            <div className="rounded-xl p-4 text-sm text-fg-muted">
              Không có dự án sử dụng dịch vụ này phù hợp với bộ lọc hiện tại.
            </div>
          ) : (
            filteredRows.map((row) => {
              const status = ITEM_STATUS[row.status] ?? {
                label: row.status,
                tone: 'neutral' as const,
              }
              const isPending = row.status === 'PENDING_PAYMENT'
              const isCancelled = row.status === 'CANCELLED'
              const remaining =
                isPending || isCancelled
                  ? null
                  : getCalendarRemainingDaysMeta(row.endDate, new Date(), 15)
              return (
                <Link
                  key={row.key}
                  to={`/projects/${row.project._id}`}
                  className="block space-y-2.5 rounded-xl surface p-3.5 transition-colors hover:border-line-strong"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-fg">{row.projectName}</p>
                      <p className="mt-0.5 truncate text-xs text-fg-muted">{row.customerName}</p>
                    </div>
                    <Badge tone={status.tone}>{status.label}</Badge>
                  </div>

                  <div className="flex items-center justify-between border-t border-line pt-2 text-xs tabular-nums">
                    <span className="text-fg-muted">Hết hạn: {formatDate(row.endDate)}</span>
                    {remaining && (
                      <span className={remaining.className}>{remaining.label}</span>
                    )}
                  </div>
                </Link>
              )
            })
          )}
        </div>

        {/* Desktop Table View */}
        <div className="hidden md:block">
          <DataTable
            columns={[
              { label: domainMode ? 'Tên miền / Khách hàng' : 'Dự án / Khách hàng' },
              { label: 'Gói dịch vụ' },
              { label: 'Nhà cung cấp' },
              { label: 'Trạng thái' },
              { label: 'Ngày hết hạn' },
            ]}
          >
            {filteredRows.length === 0 ? (
              <TableEmptyRow colSpan={5}>
                Không có dự án sử dụng dịch vụ này phù hợp với bộ lọc hiện tại.
              </TableEmptyRow>
            ) : (
              filteredRows.map((row, idx) => {
                const status = ITEM_STATUS[row.status] ?? {
                  label: row.status,
                  tone: 'neutral' as const,
                }
                const isPending = row.status === 'PENDING_PAYMENT'
              const isCancelled = row.status === 'CANCELLED'
              const remaining =
                isPending || isCancelled
                  ? null
                  : getCalendarRemainingDaysMeta(row.endDate, new Date(), 15)
                return (
                  <Tr key={row.key} index={idx}>
                    <Td>
                      <Link
                        to={`/projects/${row.project._id}`}
                        className="block font-medium text-fg transition-colors hover:text-success"
                      >
                        {row.projectName}
                      </Link>
                      <span className="mt-0.5 block text-xs text-fg-muted">{row.customerName}</span>
                    </Td>
                    <Td className="text-fg-soft">{row.packageName}</Td>
                    <Td className="text-fg-soft">{row.vendorName}</Td>
                    <Td>
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </Td>
                    <Td className="tabular-nums">
                      <div className="text-fg-soft">{formatDate(row.endDate)}</div>
                      {remaining && (
                        <div className={`mt-0.5 text-xs ${remaining.className}`}>
                          {remaining.label}
                        </div>
                      )}
                    </Td>
                  </Tr>
                )
              })
            )}
          </DataTable>
        </div>
      </Reveal>
    </>
  )
}