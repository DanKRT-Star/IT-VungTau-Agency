import type { InvoicePaymentMethod, TicketStatus, TicketType } from '../types/ticket'

export const TICKET_TYPE_LABELS: Record<TicketType, string> = {
  PROFILE_CHANGE: 'Đổi thông tin cá nhân',
  PROJECT_CREATE: 'Yêu cầu tạo dự án',
  PROJECT_CANCEL: 'Yêu cầu hủy dự án',
  SERVICE_ADD: 'Thêm gói dịch vụ',
  SERVICE_RENEW: 'Gia hạn gói dịch vụ',
  SERVICE_CANCEL: 'Hủy gói dịch vụ',
  INVOICE_PAYMENT: 'Thanh toán hóa đơn',
  OTHER: 'Yêu cầu hỗ trợ',
}

export const INVOICE_PAYMENT_METHOD_LABELS: Record<InvoicePaymentMethod, string> = {
  BANK_TRANSFER: 'Chuyển khoản ngân hàng',
  CASH: 'Tiền mặt',
  OTHER: 'Hình thức khác',
}

export const TICKET_STATUS_META: Record<TicketStatus, { label: string; className: string }> = {
  OPEN: { label: 'Đã tiếp nhận', className: 'border-primary/30 bg-primary/10 text-primary' },
  IN_REVIEW: { label: 'Đang xử lý', className: 'border-primary/30 bg-primary/10 text-primary' },
  NEEDS_INFO: {
    label: 'Cần bạn bổ sung',
    className: 'border-warning/30 bg-warning/10 text-warning',
  },
  APPROVED: { label: 'Đã duyệt', className: 'border-success/30 bg-success/10 text-success' },
  DONE: { label: 'Hoàn thành', className: 'border-success/30 bg-success/10 text-success' },
  REJECTED: { label: 'Từ chối', className: 'border-danger/30 bg-danger/10 text-danger' },
  CANCELLED: { label: 'Đã rút', className: 'border-line bg-subtle text-fg-muted' },
}

export const PROFILE_FIELD_LABELS: Record<string, string> = {
  customerType: 'Loại khách hàng',
  fullName: 'Họ tên / Tên doanh nghiệp',
  phone: 'Số điện thoại',
  email: 'Email',
  address: 'Địa chỉ',
  cccd: 'CCCD',
  taxCode: 'Mã số thuế',
  representativeName: 'Người đại diện',
  representativePhone: 'SĐT người đại diện',
}

export const formatProfileFieldValue = (field: string, value?: string) => {
  if (!value) return '-'
  if (field === 'customerType') {
    return value === 'business' ? 'Doanh nghiệp' : 'Cá nhân'
  }
  return value
}

export const getActiveItemsBlockingProjectCancel = <
  T extends { status?: string; endDate?: string | null; packageName?: string },
>(
  items: T[] = [],
  nowMs = Date.now()
): T[] =>
  items.filter((item) => {
    const status = item.status || 'ACTIVE'
    if (status === 'CANCELLED' || status === 'EXPIRED') return false
    if (!item.endDate) return true
    const endMs = new Date(item.endDate).getTime()
    return Number.isNaN(endMs) || endMs > nowMs
  })
