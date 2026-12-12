import {
  formatPresenceDuration,
  formatPresenceTime,
  type PresenceSegment,
} from '../../utils/staffPresence'
import { Badge } from '../ui/Badge'
import { DataTable, TableEmptyRow, TableLoadingRow, Td, Tr } from '../ui/DataTable'

interface Props {
  selectedDate: string
  onDateChange: (value: string) => void
  segments: PresenceSegment[]
  loading: boolean
  totalOnlineMs: number
  firstOnline: Date | null
  lastOffline: Date | null
  currentlyOnline: boolean
}

export function StaffPresenceSection({
  selectedDate,
  onDateChange,
  segments,
  loading,
  totalOnlineMs,
  firstOnline,
  lastOffline,
  currentlyOnline,
}: Props) {
  return (
    <section className="surface space-y-4 p-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-mist-100">Thời gian online</h2>
          <p className="mt-1 text-xs text-mist-400">
            Tự chuyển offline sau 5 phút không có hoạt động.
          </p>
        </div>
        <label className="grid gap-1.5 text-xs font-medium text-mist-300">
          Ngày
          <input
            type="date"
            value={selectedDate}
            onChange={(event) => onDateChange(event.target.value)}
            className="field h-10"
          />
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-ink-800/60 p-4">
          <p className="text-xs text-mist-400">Tổng thời gian online</p>
          <p className="mt-2 text-lg font-semibold text-mist-100">
            {formatPresenceDuration(totalOnlineMs)}
          </p>
        </div>
        <div className="rounded-xl bg-ink-800/60 p-4">
          <p className="text-xs text-mist-400">Bắt đầu online</p>
          <p className="mt-2 text-lg font-semibold text-mist-100">
            {firstOnline ? formatPresenceTime(firstOnline) : '—'}
          </p>
        </div>
        <div className="rounded-xl bg-ink-800/60 p-4">
          <p className="text-xs text-mist-400">Offline gần nhất</p>
          <p className="mt-2 text-lg font-semibold text-mist-100">
            {currentlyOnline ? 'Đang online' : lastOffline ? formatPresenceTime(lastOffline) : '—'}
          </p>
        </div>
      </div>

      <DataTable
        minWidth="min-w-140"
        columns={[
          { label: 'Bắt đầu' },
          { label: 'Offline lúc' },
          { label: 'Thời lượng' },
          { label: 'Trạng thái' },
        ]}
      >
        {loading ? (
          <TableLoadingRow colSpan={4} label="Đang tải thời gian online" />
        ) : segments.length === 0 ? (
          <TableEmptyRow colSpan={4}>Không có phiên hoạt động trong ngày này.</TableEmptyRow>
        ) : (
          segments.map((segment) => (
            <Tr key={segment._id}>
              <Td className="tabular-nums">{formatPresenceTime(segment.start)}</Td>
              <Td className="tabular-nums">{segment.isOnline ? '—' : formatPresenceTime(segment.end)}</Td>
              <Td className="tabular-nums">{formatPresenceDuration(segment.duration)}</Td>
              <Td>
                <Badge tone={segment.isOnline ? 'success' : 'neutral'}>
                  {segment.isOnline ? 'Đang online' : 'Đã offline'}
                </Badge>
              </Td>
            </Tr>
          ))
        )}
      </DataTable>
    </section>
  )
}