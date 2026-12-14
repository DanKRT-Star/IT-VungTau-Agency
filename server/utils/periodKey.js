import { toVnShifted } from '#utils/time.js'

// Tuần / tháng tính theo ngày Việt Nam, không phụ thuộc múi giờ của server

// Trả về ISO week key dạng "2026-W50"
export const getWeekPeriodKey = (inputDate = new Date()) => {
  const date = toVnShifted(inputDate)
  const utcDate = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  const dayNum = utcDate.getUTCDay() || 7
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil(((utcDate - yearStart) / 86400000 + 1) / 7)
  return `${utcDate.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`
}

// Trả về month key dạng "2026-12"
export const getMonthPeriodKey = (inputDate = new Date()) => {
  const date = toVnShifted(inputDate)
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  return `${y}-${m}`
}

export const resolvePeriodKey = (frequency, periodKey) => {
  if (typeof periodKey === 'string' && periodKey.trim()) return periodKey.trim()
  return frequency === 'MONTHLY' ? getMonthPeriodKey() : getWeekPeriodKey()
}