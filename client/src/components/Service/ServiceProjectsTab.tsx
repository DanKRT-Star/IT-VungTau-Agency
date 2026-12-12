import { useState } from 'react'
import { Link } from 'react-router-dom'
import { formatDate } from '../../utils/format'
import { ITEM_STATUS } from '../../utils/serviceItem'
import { matchesSearch } from '../../utils/search'
import type { ServiceProjectRow, TldOption } from '../../utils/serviceProjects'
import { Reveal } from '../Animation/Reveal'
import { Badge } from '../ui/Badge'
import { ListToolbar } from '../ui/ListToolbar'
import { DataTable, TableEmptyRow, Td, Tr } from '../ui/DataTable'

const MS_PER_DAY = 1000 * 60 * 60 * 24

function getRemainingDaysMeta(endDateValue: string | Date | undefined) {
  if (!endDateValue) return null

  const end = new Date(endDateValue)
  if (Number.isNaN(end.getTime())) return null

  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const startOfEndDay = new Date(end.getFullYear(), end.getMonth(), end.getDate())
  const diffDays = Math.round((startOfEndDay.getTime() - startOfToday.getTime()) / MS_PER_DAY)

  if (diffDays < 0) {
    return {
      label: `Quá hạn ${Math.abs(diffDays)} ngày`,
      className: 'text-danger font-medium',
    }
  }
  if (diffDays === 0) {
    return {
      label: 'Hết hạn hôm nay',
      className: 'text-warning font-medium',
    }
  }
  if (diffDays <= 15) {
    return {
      label: `Còn ${diffDays} ngày`,
      className: 'text-warning font-medium',
    }
  }
  return {
    label: `Còn ${diffDays} ngày`,
    className: 'text-mist-400',
  }
}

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
            <label className="grid gap-1.5 text-xs font-medium text-mist-300">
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
            filteredRows.map((row) => {
              const status = ITEM_STATUS[row.status] ?? {
                label: row.status,
                tone: 'neutral' as const,
              }
              const remaining = getRemainingDaysMeta(row.endDate)
              return (
                <Tr key={row.key}>
                  <Td>
                    <Link
                      to={`/projects/${row.project._id}`}
                      className="block font-medium text-mist-100 transition-colors hover:text-rev"
                    >
                      {row.projectName}
                    </Link>
                    <span className="mt-0.5 block text-xs text-mist-400">{row.customerName}</span>
                  </Td>
                  <Td className="text-mist-300">{row.packageName}</Td>
                  <Td className="text-mist-300">{row.vendorName}</Td>
                  <Td>
                    <Badge tone={status.tone}>{status.label}</Badge>
                  </Td>
                  <Td className="tabular-nums">
                    <div className="text-mist-300">{formatDate(row.endDate)}</div>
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
      </Reveal>
    </>
  )
}