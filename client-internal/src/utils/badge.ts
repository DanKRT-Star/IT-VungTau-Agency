export type BadgeTone = 'success' | 'warning' | 'danger' | 'brand' | 'info' | 'neutral'

// Tông màu: nền nhạt + viền nhạt + chữ cùng màu ngữ nghĩa
export const BADGE_TONES: Record<BadgeTone, string> = {
  success: 'border-success/30 bg-success/10 text-success',          // Tạo mới / Thành công (Xanh lá)
  warning: 'border-warning/30 bg-warning/15 text-warning', // Edit / Cảnh báo (Cam)
  danger: 'border-danger/30 bg-danger/10 text-danger',   // Xóa / Nguy hiểm (Đỏ)
  info: 'border-primary/30 bg-primary/10 text-primary',           // Chi tiết / Thông tin (Xanh dương)
  brand: 'border-primary/30 bg-primary/10 text-primary',          // Thương hiệu (Xanh dương)
  neutral: 'border-line-strong bg-hover text-fg-soft',     // Trung tính
}