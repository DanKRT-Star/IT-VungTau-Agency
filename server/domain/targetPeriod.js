import { DAY_MS, toVnShifted } from '#utils/time.js'
import { getMonthPeriodKey, getWeekPeriodKey } from '#utils/periodKey.js'

const keyOf = (frequency, date) =>
  frequency === 'MONTHLY' ? getMonthPeriodKey(date) : getWeekPeriodKey(date)

// Kỳ liền trước kỳ hiện tại
export const previousPeriodKey = (frequency, now = new Date()) => {
  if (frequency !== 'MONTHLY') return getWeekPeriodKey(new Date(now.getTime() - 7 * DAY_MS))
  const dayOfMonth = toVnShifted(now).getUTCDate()
  return getMonthPeriodKey(new Date(now.getTime() - dayOfMonth * DAY_MS))
}

// Kỳ có nằm trong thời gian hiệu lực startDate - endDate của chỉ tiêu không
export const isPeriodInTarget = (target, periodKey) =>
  (!target.startDate || periodKey >= keyOf(target.frequency, target.startDate)) &&
  (!target.endDate || periodKey <= keyOf(target.frequency, target.endDate))

// % của kỳ đã qua tính theo chỉ tiêu lúc nộp (hoặc chỉ tiêu đã khóa của kỳ đó nếu lượt nộp bị xóa/nộp lại)
export const targetCountFor = (target, periodKey, logs, now = new Date()) => {
  if (periodKey >= keyOf(target.frequency, now)) return target.targetCount
  const fromLog = logs.find((log) => log.targetCount)?.targetCount
  if (fromLog) return fromLog
  const locked = (target.lockedPeriodTargets || []).find((entry) => entry.periodKey === periodKey)
  return locked?.targetCount ?? target.targetCount
}
