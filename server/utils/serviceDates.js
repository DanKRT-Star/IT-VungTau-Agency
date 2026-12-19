// Cộng tháng nhưng không tràn sang tháng sau: 31/01 + 1 tháng = 28/02 (hoặc 29/02), không phải 03/03
export const addMonths = (date, months) => {
  const result = new Date(date)
  const day = result.getDate()
  result.setDate(1)
  result.setMonth(result.getMonth() + months)
  const lastDayOfMonth = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate()
  result.setDate(Math.min(day, lastDayOfMonth))
  return result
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
//   (hoặc ngày client gửi lên nếu hợp lệ). Ngày hết hạn đang lưu đã gồm các lần gia hạn.
// - Gói cũ, kỳ gốc đổi: dịch ngày hết hạn đang lưu đúng bằng mức chênh của kỳ gốc,
//   để không làm mất phần đã gia hạn (kể cả khi từng gia hạn muộn sau khi hết hạn).
export const resolveServiceItemEndDate = ({
  existing,
  start,
  duration,
  durationUnit,
  requestedEndDate,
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
    const requested = requestedEndDate == null ? null : new Date(requestedEndDate)
    if (isValidDate(requested)) return requested
    return isValidDate(storedEnd) ? storedEnd : freshEnd
  }

  const hasRenewals = (existing.renewals?.length || 0) > 0
  if (!hasRenewals || !isValidDate(storedEnd) || !isValidDate(storedStart)) return freshEnd

  const oldOriginalEnd = calculateEndDate(storedStart, existing.duration, existing.durationUnit)
  return new Date(storedEnd.getTime() + (freshEnd.getTime() - oldOriginalEnd.getTime()))
}
