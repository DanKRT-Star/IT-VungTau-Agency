import type { ProjectStatus, ServiceItemStatus } from '../../types/portal'

export const PROJECT_STATUS_META: Record<ProjectStatus, { label: string; className: string }> = {
  DRAFT: { label: 'Chờ thanh toán', className: 'border-warning/30 bg-warning/10 text-warning' },
  ACTIVE: { label: 'Đang hoạt động', className: 'border-success/30 bg-success/10 text-success' },
  PAUSED: { label: 'Tạm dừng', className: 'border-warning/30 bg-warning/10 text-warning' },
  COMPLETED: { label: 'Hoàn thành', className: 'border-primary/30 bg-primary/10 text-primary' },
  CANCELLED: { label: 'Đã hủy', className: 'border-danger/30 bg-danger/10 text-danger' },
}

export const ITEM_STATUS_META: Record<ServiceItemStatus, { label: string; className: string }> = {
  PENDING_PAYMENT: {
    label: 'Chờ thanh toán',
    className: 'border-warning/30 bg-warning/10 text-warning',
  },
  ACTIVE: { label: 'Đang hoạt động', className: 'border-success/30 bg-success/10 text-success' },
  EXPIRING_SOON: {
    label: 'Sắp hết hạn',
    className: 'border-warning/30 bg-warning/10 text-warning',
  },
  EXPIRED: { label: 'Đã hết hạn', className: 'border-danger/30 bg-danger/10 text-danger' },
  RENEWED: { label: 'Đã gia hạn', className: 'border-primary/30 bg-primary/10 text-primary' },
  CANCELLED: { label: 'Đã hủy', className: 'border-line bg-subtle text-fg-muted' },
}
