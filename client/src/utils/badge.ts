export type BadgeTone = 'success' | 'warning' | 'danger' | 'brand' | 'info' | 'neutral'

// Tông màu: nền nhạt + viền nhạt + chữ cùng màu ngữ nghĩa
export const BADGE_TONES: Record<BadgeTone, string> = {
  success: 'border-rev/30 bg-rev/10 text-rev',          // Tạo mới / Thành công (Xanh lá)
  warning: 'border-warning/30 bg-warning/15 text-warning', // Edit / Cảnh báo (Cam)
  danger: 'border-danger/30 bg-danger/10 text-danger',   // Xóa / Nguy hiểm (Đỏ)
  info: 'border-info/30 bg-info/10 text-info',           // Chi tiết / Thông tin (Xanh dương)
  brand: 'border-info/30 bg-info/10 text-info',          // Thương hiệu (Xanh dương)
  neutral: 'border-ink-600 bg-ink-700 text-mist-300',     // Trung tính
}