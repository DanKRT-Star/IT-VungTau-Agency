import type { StatsGroupBy } from '../../types/stats'

export type RangePreset =
  'today' | '7d' | '30d' | 'thisMonth' | '3m' | '6m' | '12m' | 'thisYear' | 'custom'

export type GroupByChoice = StatsGroupBy | 'auto'

export const PRESETS: { id: RangePreset; label: string }[] = [
  { id: 'today', label: 'Hôm nay' },
  { id: '7d', label: '7 ngày' },
  { id: '30d', label: '30 ngày' },
  { id: 'thisMonth', label: 'Tháng này' },
  { id: '3m', label: '3 tháng' },
  { id: '6m', label: '6 tháng' },
  { id: '12m', label: '12 tháng' },
  { id: 'thisYear', label: 'Năm nay' },
  { id: 'custom', label: 'Tùy chọn' },
]

export const GROUP_BY_ORDER: StatsGroupBy[] = ['hour', 'day', 'week', 'month', 'quarter', 'year']

// Giữ đồng bộ với MAX_BUCKETS ở backend
export const MAX_BUCKETS = 400

// Ngày tùy chọn, dạng yyyy-mm-dd (giá trị của <input type="date">)
export interface CustomRange {
  from: string
  to: string
}

export interface ResolvedRange {
  from: Date
  to: Date
}

const DAY = 24 * 60 * 60 * 1000
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const p2 = (n: number) => String(n).padStart(2, '0')

export const toDateInput = (d: Date) =>
  `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`

const fromDateInput = (value: string, endOfDay: boolean) => {
  const [y, m, d] = value.split('-').map(Number)
  if (!y || !m || !d) return null
  return endOfDay ? new Date(y, m - 1, d, 23, 59, 59, 999) : new Date(y, m - 1, d)
}

// Trả null khi khoảng tùy chọn chưa đủ hoặc ngược (từ > đến)
export function resolveRange(
  preset: RangePreset,
  custom: CustomRange,
  now: Date = new Date()
): ResolvedRange | null {
  const y = now.getFullYear()
  const m = now.getMonth()
  switch (preset) {
    case 'today':
      return { from: startOfDay(now), to: now }
    case '7d':
      return { from: startOfDay(new Date(now.getTime() - 6 * DAY)), to: now }
    case '30d':
      return { from: startOfDay(new Date(now.getTime() - 29 * DAY)), to: now }
    case 'thisMonth':
      return { from: new Date(y, m, 1), to: now }
    case '3m':
      return { from: new Date(y, m - 2, 1), to: now }
    case '6m':
      return { from: new Date(y, m - 5, 1), to: now }
    case '12m':
      return { from: new Date(y, m - 11, 1), to: now }
    case 'thisYear':
      return { from: new Date(y, 0, 1), to: now }
    case 'custom': {
      const from = fromDateInput(custom.from, false)
      const to = fromDateInput(custom.to, true)
      if (!from || !to || from > to) return null
      return { from, to }
    }
  }
}

// Giữ đồng bộ với autoGroupBy ở backend
export function suggestGroupBy({ from, to }: ResolvedRange): StatsGroupBy {
  const days = (to.getTime() - from.getTime()) / DAY
  if (days <= 2) return 'hour'
  if (days <= 45) return 'day'
  if (days <= 100) return 'week'
  if (days <= 3 * 366) return 'month'
  if (days <= 8 * 366) return 'quarter'
  return 'year'
}

const UNIT_MS: Record<StatsGroupBy, number> = {
  hour: 60 * 60 * 1000,
  day: DAY,
  week: 7 * DAY,
  month: 30.44 * DAY,
  quarter: 91.31 * DAY,
  year: 365.25 * DAY,
}

// Ước lượng số cột để vô hiệu hóa các cách nhóm quá dày (backend mới là nơi kiểm tra chính xác)
export function groupByFits({ from, to }: ResolvedRange, groupBy: StatsGroupBy) {
  return Math.ceil((to.getTime() - from.getTime()) / UNIT_MS[groupBy]) + 1 <= MAX_BUCKETS
}

export function describeRange({ from, to }: ResolvedRange) {
  const fmt = (d: Date) => d.toLocaleDateString('vi-VN')
  return startOfDay(from).getTime() === startOfDay(to).getTime()
    ? fmt(from)
    : `${fmt(from)} – ${fmt(to)}`
}
