import { VN_OFFSET_MS } from '#utils/time.js'

// Cộng tháng theo LỊCH VIỆT NAM (UTC+7), không phụ thuộc múi giờ server,
// và không tràn sang tháng sau: 31/01 + 1 tháng = 28/02 (hoặc 29/02), không phải 03/03
export const addMonths = (date, months) => {
  const vn = new Date(new Date(date).getTime() + VN_OFFSET_MS)
  const day = vn.getUTCDate()
  vn.setUTCDate(1)
  vn.setUTCMonth(vn.getUTCMonth() + months)
  const lastDayOfMonth = new Date(
    Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth() + 1, 0)
  ).getUTCDate()
  vn.setUTCDate(Math.min(day, lastDayOfMonth))
  return new Date(vn.getTime() - VN_OFFSET_MS)
}

export const calculateEndDate = (startDate, duration, durationUnit) => {
  const months = Number(duration) * (durationUnit === 'YEAR' ? 12 : 1)
  return addMonths(startDate, months)
}

// Số tháng một lần gia hạn (hoặc kỳ gốc) kéo dài
export const monthsOf = (duration, durationUnit) =>
  Number(duration) * (durationUnit === 'YEAR' ? 12 : 1)

const isValidDate = (value) => value instanceof Date && !Number.isNaN(value.getTime())

// Ngày hết hạn của một gói khi SỬA dự án.
// - Gói mới: luôn tính từ ngày bắt đầu + thời lượng.
// - Gói cũ, kỳ gốc (ngày bắt đầu / thời lượng / đơn vị) không đổi: giữ ngày hết hạn đang lưu
//   (không nhận ngày client gửi lên). Ngày hết hạn đang lưu đã gồm các lần gia hạn.
// - Gói cũ, kỳ gốc đổi: dịch ngày hết hạn đang lưu đúng bằng mức chênh của kỳ gốc,
//   để không làm mất phần đã gia hạn (kể cả khi từng gia hạn muộn sau khi hết hạn).
export const resolveServiceItemEndDate = ({
  existing,
  start,
  duration,
  durationUnit,
}) => {
  const freshEnd = calculateEndDate(start, duration, durationUnit)
  if (!existing) return freshEnd

  const storedEnd = new Date(existing.endDate)
  const storedStart = new Date(existing.startDate)
  const termChanged =
    new Date(start).getTime() !== storedStart.getTime() ||
    Number(duration) !== Number(existing.duration) ||
    durationUnit !== existing.durationUnit

  if (!termChanged) {
    return isValidDate(storedEnd) ? storedEnd : freshEnd
  }

  const hasRenewals = (existing.renewals?.length || 0) > 0
  if (!hasRenewals || !isValidDate(storedEnd) || !isValidDate(storedStart)) return freshEnd

  const oldOriginalEnd = calculateEndDate(storedStart, existing.duration, existing.durationUnit)
  return new Date(storedEnd.getTime() + (freshEnd.getTime() - oldOriginalEnd.getTime()))
}
