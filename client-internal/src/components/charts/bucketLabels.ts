import type { StatsGroupBy } from '../../types/stats'

export const GROUP_BY_LABEL: Record<StatsGroupBy, string> = {
  hour: 'giờ',
  day: 'ngày',
  week: 'tuần',
  month: 'tháng',
  quarter: 'quý',
  year: 'năm',
}

const p2 = (n: number) => String(n).padStart(2, '0')
const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']

const parseDay = (key: string) => {
  const [y, m, d] = key.slice(0, 10).split('-').map(Number)
  return { y, m, d }
}
const dm = (dt: Date) => `${p2(dt.getUTCDate())}/${p2(dt.getUTCMonth() + 1)}`

// Nhãn ngắn trên trục X
export function formatBucketAxis(key: string, groupBy: StatsGroupBy): string {
  const k = String(key)
  switch (groupBy) {
    case 'hour':
      return `${k.slice(11, 13)}h`
    case 'day':
    case 'week':
      return `${k.slice(8, 10)}/${k.slice(5, 7)}`
    case 'month':
      return `${k.slice(5, 7)}/${k.slice(2, 4)}`
    case 'quarter':
      return `${k.slice(5)}/${k.slice(2, 4)}`
    default:
      return k
  }
}

// Nhãn đầy đủ trong tooltip
export function formatBucketTooltip(key: string, groupBy: StatsGroupBy): string {
  const k = String(key)
  switch (groupBy) {
    case 'hour':
      return `${k.slice(11, 13)}:00 · ${k.slice(8, 10)}/${k.slice(5, 7)}/${k.slice(0, 4)}`
    case 'day': {
      const { y, m, d } = parseDay(k)
      const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
      return `${wd}, ${p2(d)}/${p2(m)}/${y}`
    }
    case 'week': {
      const { y, m, d } = parseDay(k)
      const end = new Date(Date.UTC(y, m - 1, d + 6))
      return `Tuần ${p2(d)}/${p2(m)} – ${dm(end)}/${end.getUTCFullYear()}`
    }
    case 'month':
      return `Tháng ${k.slice(5, 7)}/${k.slice(0, 4)}`
    case 'quarter':
      return `Quý ${k.slice(6)}/${k.slice(0, 4)}`
    default:
      return `Năm ${k}`
  }
}
