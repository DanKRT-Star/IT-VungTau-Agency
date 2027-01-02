// Chuẩn hóa mốc thời gian thanh toán thực tế để ghi nhận doanh thu và tính kỳ gói.
// Luôn kẹp trong [max(now - 90 ngày, minDate - 1 ngày, đầu tháng VN hiện tại nếu không cho lùi tháng), now]
// để không cho phép lùi ngày quá xa, vượt rào khóa sổ tháng trước hoặc ghi vào tương lai.
import { DAY_MS, VN_OFFSET_MS } from '#utils/time.js'

const MAX_BACKDATE_MS = 90 * DAY_MS

const startOfCurrentVnMonthMs = (now) => {
  const vnNow = new Date(now.getTime() + VN_OFFSET_MS)
  return Date.UTC(vnNow.getUTCFullYear(), vnNow.getUTCMonth(), 1) - VN_OFFSET_MS
}

export const resolveSafeEffectiveDate = ({
  txDate,
  invoice,
  now = new Date(),
  minDate = null,
  allowPastMonth = true,
}) => {
  const parsed =
    txDate instanceof Date
      ? txDate
      : typeof txDate === 'string' || typeof txDate === 'number'
        ? new Date(txDate)
        : null
  if (!parsed || Number.isNaN(parsed.getTime())) {
    return { effectiveAt: now, paidAt: now, clamped: true }
  }
  const nowMs = now.getTime()
  const baseDate = minDate ?? invoice?.issuedAt
  const baseMs = baseDate ? new Date(baseDate).getTime() : NaN
  let minAllowedMs = Math.max(
    nowMs - MAX_BACKDATE_MS,
    Number.isNaN(baseMs) ? 0 : baseMs - DAY_MS
  )
  if (!allowPastMonth) {
    minAllowedMs = Math.max(minAllowedMs, startOfCurrentVnMonthMs(now))
  }
  if (parsed.getTime() < minAllowedMs || parsed.getTime() > nowMs) {
    // Khi bị kẹp, paidAt phải khớp effectiveAt để tránh paidAt < issuedAt hoặc lệch tháng với sổ cái
    return { effectiveAt: now, paidAt: now, clamped: true }
  }
  return { effectiveAt: parsed, paidAt: parsed, clamped: false }
}
