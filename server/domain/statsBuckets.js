import { DAY_MS, VN_OFFSET_MS } from '#utils/time.js'

/* ---------------- Nhóm số liệu theo thời gian ----------------
 * Gom theo giờ Việt Nam (UTC+7, không có giờ mùa hè) để giao dịch lúc 23:30
 * không bị tính sang ngày hôm sau khi server chạy ở múi giờ UTC.
 * "shifted" = Date đã cộng 7 tiếng, đọc bằng các hàm getUTC*. */
export const GROUPS = ['hour', 'day', 'week', 'month', 'quarter', 'year']
export const GROUP_LABEL = {
  hour: 'giờ',
  day: 'ngày',
  week: 'tuần',
  month: 'tháng',
  quarter: 'quý',
  year: 'năm',
}
export const MAX_BUCKETS = 400

const pad = (n) => String(n).padStart(2, '0')
export const shift = (d) => new Date(new Date(d).getTime() + VN_OFFSET_MS)

// Đầu bucket chứa thời điểm s (tuần bắt đầu từ thứ Hai)
const floorBucket = (s, group) => {
  const y = s.getUTCFullYear()
  const m = s.getUTCMonth()
  const d = s.getUTCDate()
  switch (group) {
    case 'hour':
      return new Date(Date.UTC(y, m, d, s.getUTCHours()))
    case 'day':
      return new Date(Date.UTC(y, m, d))
    case 'week':
      return new Date(Date.UTC(y, m, d - ((s.getUTCDay() + 6) % 7)))
    case 'month':
      return new Date(Date.UTC(y, m, 1))
    case 'quarter':
      return new Date(Date.UTC(y, Math.floor(m / 3) * 3, 1))
    default:
      return new Date(Date.UTC(y, 0, 1))
  }
}

const nextBucket = (s, group) => {
  const y = s.getUTCFullYear()
  const m = s.getUTCMonth()
  const d = s.getUTCDate()
  switch (group) {
    case 'hour':
      return new Date(s.getTime() + 60 * 60 * 1000)
    case 'day':
      return new Date(Date.UTC(y, m, d + 1))
    case 'week':
      return new Date(Date.UTC(y, m, d + 7))
    case 'month':
      return new Date(Date.UTC(y, m + 1, 1))
    case 'quarter':
      return new Date(Date.UTC(y, m + 3, 1))
    default:
      return new Date(Date.UTC(y + 1, 0, 1))
  }
}

// Khóa của bucket (đầu vào là bucket đã floor): hour 2026-12-08T14, day/week 2026-12-08,
// month 2026-12, quarter 2026-Q4, year 2026
const keyOfBucketStart = (s, group) => {
  const y = s.getUTCFullYear()
  const mo = pad(s.getUTCMonth() + 1)
  const d = pad(s.getUTCDate())
  switch (group) {
    case 'hour':
      return `${y}-${mo}-${d}T${pad(s.getUTCHours())}`
    case 'day':
    case 'week':
      return `${y}-${mo}-${d}`
    case 'month':
      return `${y}-${mo}`
    case 'quarter':
      return `${y}-Q${Math.floor(s.getUTCMonth() / 3) + 1}`
    default:
      return `${y}`
  }
}

export const bucketKey = (date, group) => keyOfBucketStart(floorBucket(shift(date), group), group)

// Danh sách bucket liên tục từ `from` đến `to`, kể cả bucket không có giao dịch
export const listBuckets = (from, to, group) => {
  const keys = []
  const end = shift(to)
  let cursor = floorBucket(shift(from), group)
  while (cursor <= end && keys.length <= MAX_BUCKETS) {
    keys.push(keyOfBucketStart(cursor, group))
    cursor = nextBucket(cursor, group)
  }
  return keys
}

// Giữ đồng bộ với suggestGroupBy ở frontend (components/Dashboard/dateRange.ts)
export const autoGroupBy = (from, to) => {
  const days = (to - from) / DAY_MS
  if (days <= 2) return 'hour'
  if (days <= 45) return 'day'
  if (days <= 100) return 'week'
  if (days <= 3 * 366) return 'month'
  if (days <= 8 * 366) return 'quarter'
  return 'year'
}

export const inRange = (d, from, to) => d && new Date(d) >= from && new Date(d) <= to

export const getOrInitBucket = (map, key, init) => {
  if (!map.has(key)) map.set(key, { ...init })
  return map.get(key)
}
