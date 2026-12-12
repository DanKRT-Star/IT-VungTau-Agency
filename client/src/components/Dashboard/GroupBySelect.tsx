import type { StatsGroupBy } from '../../types/stats'
import { GROUP_BY_LABEL } from '../charts/bucketLabels'
import { GROUP_BY_ORDER, type GroupByChoice } from './dateRange'

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function GroupBySelect({
  value,
  suggested,
  isDisabled,
  onChange,
}: {
  value: GroupByChoice
  suggested: StatsGroupBy
  // Cách nhóm tạo quá nhiều cột với khoảng đang chọn
  isDisabled: (groupBy: StatsGroupBy) => boolean
  onChange: (value: GroupByChoice) => void
}) {
  return (
    <label className="flex items-center gap-2 text-xs text-mist-300">
      Nhóm theo
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as GroupByChoice)}
        className="rounded-lg border border-ink-700 bg-ink-900 px-2.5 py-1.5 text-xs text-mist-100 scheme-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-warning"
      >
        <option value="auto">Tự động ({GROUP_BY_LABEL[suggested]})</option>
        {GROUP_BY_ORDER.map((g) => (
          <option key={g} value={g} disabled={isDisabled(g)}>
            {cap(GROUP_BY_LABEL[g])}
          </option>
        ))}
      </select>
    </label>
  )
}
