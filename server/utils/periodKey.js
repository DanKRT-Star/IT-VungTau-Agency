import { DAY_MS, toVnShifted } from '#utils/time.js'

// Tuần / tháng tính theo ngày Việt Nam, không phụ thuộc múi giờ của server

// Trả về ISO week key dạng "2026-W50"
export const getWeekPeriodKey = (inputDate = new Date()) => {
  const date = toVnShifted(inputDate)
  const utcDate = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  const dayNum = utcDate.getUTCDay() || 7
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil(((utcDate - yearStart) / DAY_MS + 1) / 7)
  return `${utcDate.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`
}

// Trả về month key dạng "2026-12"
export const getMonthPeriodKey = (inputDate = new Date()) => {
  const date = toVnShifted(inputDate)
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  return `${y}-${m}`
}

const WEEK_KEY_PATTERN = /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/
const MONTH_KEY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/

export const isValidPeriodKey = (frequency, periodKey) =>
  (frequency === 'MONTHLY' ? MONTH_KEY_PATTERN : WEEK_KEY_PATTERN).test(periodKey)

// periodKey do client gửi phải đúng định dạng; không gửi thì lấy kỳ hiện tại
export const resolvePeriodKey = (frequency, periodKey) => {
  if (typeof periodKey === 'string' && periodKey.trim()) {
    const key = periodKey.trim()
    if (!isValidPeriodKey(frequency, key)) {
      const error = new Error('Kỳ chỉ tiêu không hợp lệ')
      error.statusCode = 400
      throw error
    }
    return key
  }
  return frequency === 'MONTHLY' ? getMonthPeriodKey() : getWeekPeriodKey()
}