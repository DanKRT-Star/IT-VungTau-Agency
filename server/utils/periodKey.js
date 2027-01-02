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

const WEEK_KEY_PATTERN = /^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/
const MONTH_KEY_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/

// Ngày 28/12 luôn thuộc tuần ISO cuối cùng của năm đó (52 hoặc 53)
const getIsoWeeksInYear = (year) => {
  const dec28 = new Date(Date.UTC(year, 11, 28))
  const dayNum = dec28.getUTCDay() || 7
  dec28.setUTCDate(dec28.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(dec28.getUTCFullYear(), 0, 1))
  return Math.ceil(((dec28 - yearStart) / DAY_MS + 1) / 7)
}

export const isValidPeriodKey = (frequency, periodKey) => {
  if (typeof periodKey !== 'string') return false
  if (frequency === 'MONTHLY') {
    const match = MONTH_KEY_PATTERN.exec(periodKey)
    return Boolean(match && Number(match[1]) >= 1000)
  }
  const match = WEEK_KEY_PATTERN.exec(periodKey)
  if (!match) return false
  const year = Number(match[1])
  const week = Number(match[2])
  return year >= 1000 && week <= getIsoWeeksInYear(year)
}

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