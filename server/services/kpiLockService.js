import KpiSnapshot from '#models/KpiSnapshot.js'
import { getVnMonthRange } from '#domain/kpiMonth.js'
import { VN_OFFSET_MS } from '#utils/time.js'

const monthKeyOf = (date) =>
  new Date(new Date(date).getTime() + VN_OFFSET_MS).toISOString().slice(0, 7)

// Kiểm tra một mốc hoàn thành có nằm trong tháng Việt Nam đã kết thúc
// hoặc tháng đã được quản trị viên chốt KpiSnapshot hay không.
export const isDateInLockedKpiMonth = async (date, { now = new Date(), session = null } = {}) => {
  if (!date) return false
  const parsed = new Date(date)
  if (Number.isNaN(parsed.getTime())) return false
  const range = getVnMonthRange(monthKeyOf(parsed))
  if (!range) return false
  if (range.to <= now) return true
  const query = KpiSnapshot.exists({ from: range.from, to: range.to, closedBy: { $ne: null } })
  if (session) query.session(session)
  return Boolean(await query)
}

export const findLockedKpiDate = async (dates = [], options = {}) => {
  const seenMonths = new Set()
  for (const raw of dates) {
    if (!raw) continue
    const parsed = new Date(raw)
    if (Number.isNaN(parsed.getTime())) continue
    const key = monthKeyOf(parsed)
    if (seenMonths.has(key)) continue
    seenMonths.add(key)
    if (await isDateInLockedKpiMonth(parsed, options)) return parsed
  }
  return null
}
