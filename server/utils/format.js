import { APP_TIMEZONE } from '#utils/time.js'

export const formatVND = (amount) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount)

// Ngày theo giờ Việt Nam, dạng ngắn (vd 1/2/2026): dùng cho lịch sử dự án
export const formatDate = (date) =>
  new Date(date).toLocaleDateString('vi-VN', { timeZone: APP_TIMEZONE })

// Ngày theo giờ Việt Nam, luôn đủ 2 chữ số (vd 01/02/2026): dùng cho email gửi khách
export const formatDatePadded = (date) =>
  new Date(date).toLocaleDateString('vi-VN', {
    timeZone: APP_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })

export const unitLabel = (unit) => (unit === 'YEAR' ? 'năm' : 'tháng')
