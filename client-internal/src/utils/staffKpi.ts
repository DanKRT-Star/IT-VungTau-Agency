// Khớp MAX_RANGE_DAYS ở backend (utils/staffKpi.js)
export const KPI_MAX_RANGE_DAYS = 93

export type KpiPreset = 'thisMonth' | 'lastMonth' | 'last30' | 'custom'

export const KPI_PRESETS: { value: KpiPreset; label: string }[] = [
  { value: 'thisMonth', label: 'Tháng này' },
  { value: 'lastMonth', label: 'Tháng trước' },
  { value: 'last30', label: '30 ngày gần nhất' },
  { value: 'custom', label: 'Tùy chọn' },
]

const DAY_MS = 24 * 60 * 60 * 1000

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate())
const addDays = (date: Date, days: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)

export type KpiRange =
  | { from: string; to: string; error: null }
  | { from: null; to: null; error: string }

const invalid = (error: string): KpiRange => ({ from: null, to: null, error })

// Khoảng thời gian [from, to) theo giờ máy người xem; customFrom / customTo dạng YYYY-MM-DD (to tính cả ngày đó)
export const getKpiRange = (
  preset: KpiPreset,
  customFrom: string,
  customTo: string
): KpiRange => {
  const today = startOfDay(new Date())
  let from: Date
  let to: Date

  if (preset === 'thisMonth') {
    from = new Date(today.getFullYear(), today.getMonth(), 1)
    to = new Date(today.getFullYear(), today.getMonth() + 1, 1)
  } else if (preset === 'lastMonth') {
    from = new Date(today.getFullYear(), today.getMonth() - 1, 1)
    to = new Date(today.getFullYear(), today.getMonth(), 1)
  } else if (preset === 'last30') {
    from = addDays(today, -29)
    to = addDays(today, 1)
  } else {
    if (!customFrom || !customTo) return invalid('Chọn đủ ngày bắt đầu và ngày kết thúc.')
    const start = new Date(`${customFrom}T00:00:00`)
    const end = new Date(`${customTo}T00:00:00`)
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return invalid('Ngày không hợp lệ.')
    }
    from = start
    to = addDays(end, 1)
    if (to <= from) return invalid('Ngày kết thúc phải sau hoặc trùng ngày bắt đầu.')
    if ((to.getTime() - from.getTime()) / DAY_MS > KPI_MAX_RANGE_DAYS) {
      return invalid(`Chỉ xem được tối đa ${KPI_MAX_RANGE_DAYS} ngày một lần.`)
    }
  }

  return { from: from.toISOString(), to: to.toISOString(), error: null }
}

// 'YYYY-MM' nếu [from, to) là trọn một tháng đã kết thúc (chốt được), ngược lại null
export const getClosableMonth = (fromIso: string, toIso: string) => {
  const from = new Date(fromIso)
  const nextMonth = new Date(from.getFullYear(), from.getMonth() + 1, 1)
  const isFullMonth = from.getDate() === 1 && new Date(toIso).getTime() === nextMonth.getTime()
  return isFullMonth && nextMonth <= new Date()
    ? `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}`
    : null
}

const ymd = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

// Tên file báo cáo: prefix_từ-ngày_đến-ngày.xlsx (ngày kết thúc là ngày cuối cùng của kỳ)
export const kpiFileName = (prefix: string, fromIso: string, toIso: string) =>
  `${prefix}_${ymd(new Date(fromIso))}_${ymd(new Date(new Date(toIso).getTime() - 1))}.xlsx`