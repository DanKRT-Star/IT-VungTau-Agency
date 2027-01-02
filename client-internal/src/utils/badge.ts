export type BadgeTone = 'success' | 'warning' | 'danger' | 'brand' | 'info' | 'neutral'

// Tông màu: nền nhạt + viền nhạt + chữ cùng màu ngữ nghĩa
export const BADGE_TONES: Record<BadgeTone, string> = {
  success: 'border-success/30 bg-success/10 text-success-text', // Tạo mới / Thành công (Xanh lá)
  warning: 'border-warning/30 bg-warning/15 text-warning-text', // Edit / Cảnh báo (Cam)
  danger: 'border-danger/30 bg-danger/10 text-danger', // Xóa / Nguy hiểm (Đỏ)
  info: 'border-primary/30 bg-primary/10 text-info-text', // Chi tiết / Thông tin
  brand: 'border-primary/30 bg-primary/10 text-primary-text', // Thương hiệu
  neutral: 'border-line-strong bg-hover text-fg-soft', // Trung tính
}