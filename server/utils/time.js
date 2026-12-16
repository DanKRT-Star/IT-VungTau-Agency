// Múi giờ nghiệp vụ: Việt Nam (UTC+7, không có giờ mùa hè).
// Server có thể chạy ở múi giờ bất kỳ (thường là UTC), nên không dùng getDate / getHours / toISOString
// để lấy "ngày nghiệp vụ"; dùng các hàm dưới đây.

export const APP_TIMEZONE = 'Asia/Ho_Chi_Minh'
export const VN_OFFSET_MS = 7 * 60 * 60 * 1000
export const DAY_MS = 24 * 60 * 60 * 1000

const pad = (value) => String(value).padStart(2, '0')

// Date đã cộng 7 tiếng: đọc bằng getUTC* sẽ ra ngày giờ theo Việt Nam
export const toVnShifted = (value = new Date()) =>
  new Date(new Date(value).getTime() + VN_OFFSET_MS)

// Ngày theo giờ Việt Nam: 'YYYYMMDD' (hoặc 'YYYY-MM-DD' với separator '-')
export const formatVnDateKey = (value = new Date(), separator = '') => {
  const date = toVnShifted(value)
  return [date.getUTCFullYear(), pad(date.getUTCMonth() + 1), pad(date.getUTCDate())].join(
    separator
  )
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/

// Deadline là một NGÀY (không có giờ), lưu dưới dạng 00:00 UTC của ngày đó.
// staffKpi.dueAt dựa vào quy ước này: hạn cuối là hết ngày đó theo giờ Việt Nam.
// Nhận null / '' / undefined (xóa hạn), 'YYYY-MM-DD', hoặc chuỗi ISO / Date / timestamp
// (lấy ngày theo giờ Việt Nam). Trả { value: Date | null } hoặc { error: true }.
export const parseDeadline = (input) => {
  if (input === null || input === undefined || input === '') return { value: null }

  if (typeof input === 'string') {
    const match = DATE_ONLY.exec(input.trim())
    if (match) {
      const [year, month, day] = match.slice(1).map(Number)
      const date = new Date(Date.UTC(year, month - 1, day))
      // JS chấp nhận 2026-02-31 và tràn sang 03/03: so lại để loại ngày không tồn tại
      const isReal =
        date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day
      return isReal ? { value: date } : { error: true }
    }
  }

  const isAcceptedType =
    typeof input === 'string' || typeof input === 'number' || input instanceof Date
  if (!isAcceptedType) return { error: true }

  const instant = new Date(input)
  if (Number.isNaN(instant.getTime())) return { error: true }
  const vn = toVnShifted(instant)
  return { value: new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate())) }
}