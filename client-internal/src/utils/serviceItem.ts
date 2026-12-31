import type { ProjectServiceItem } from '../types/project'
import { BADGE_TONES, type BadgeTone } from './badge'

interface StatusStyle {
  label: string
  tone: BadgeTone
  /** Giữ lại để các nơi cũ đang dùng `.className` vẫn chạy; luôn lấy từ BADGE_TONES */
  className: string
}

const status = (label: string, tone: BadgeTone): StatusStyle => ({
  label,
  tone,
  className: BADGE_TONES[tone],
})

export const ITEM_STATUS: Record<string, StatusStyle> = {
  PENDING_PAYMENT: status('Chờ thanh toán', 'warning'),
  ACTIVE: status('Đang dùng', 'success'),
  EXPIRING_SOON: status('Sắp hết hạn', 'warning'),
  EXPIRED: status('Đã hết hạn', 'danger'),
  RENEWED: status('Đã gia hạn', 'brand'),
  CANCELLED: status('Đã hủy', 'neutral'),
}

export const PROJECT_STATUS: Record<string, StatusStyle> = {
  DRAFT: status('Chờ thanh toán', 'warning'),
  ACTIVE: status('Đang hoạt động', 'success'),
  PAUSED: status('Tạm dừng', 'warning'),
  COMPLETED: status('Hoàn thành', 'brand'),
  CANCELLED: status('Đã hủy', 'danger'),
}

export const isRunning = (item: ProjectServiceItem) =>
  item.status === undefined || item.status === 'ACTIVE' || item.status === 'EXPIRING_SOON'

// Tổng thời lượng = thời lượng gốc + các lần gia hạn
export const getTotalDuration = (item: ProjectServiceItem) =>
  item.duration + (item.renewals || []).reduce((sum, r) => sum + r.duration, 0)

export const isExpired = (item: ProjectServiceItem) => item.status === 'EXPIRED'

// Gói hủy được: đang chạy và chưa báo hủy (hủy khi đến hạn), hoặc đã hết hạn (xác nhận hủy ngay)
export const canCancelItem = (item: ProjectServiceItem) =>
  (isRunning(item) && !item.cancelAtEnd) || isExpired(item)