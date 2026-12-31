import type { InvoicePaymentMethod, TicketStatus, TicketType } from '../types/ticket'
import type { BadgeTone } from '../components/ui/Badge'

export const TICKET_TYPE_LABELS: Record<TicketType, string> = {
  PROFILE_CHANGE: 'Đổi thông tin khách hàng',
  PROJECT_CREATE: 'Tạo dự án mới',
  PROJECT_CANCEL: 'Hủy dự án',
  SERVICE_ADD: 'Thêm gói dịch vụ',
  SERVICE_RENEW: 'Gia hạn gói dịch vụ',
  SERVICE_CANCEL: 'Hủy gói dịch vụ',
  INVOICE_PAYMENT: 'Thanh toán hóa đơn',
  OTHER: 'Hỗ trợ khác',
}

export const INVOICE_PAYMENT_METHOD_LABELS: Record<InvoicePaymentMethod, string> = {
  BANK_TRANSFER: 'Chuyển khoản ngân hàng',
  CASH: 'Tiền mặt',
  OTHER: 'Hình thức khác',
}

export const TICKET_STATUS_META: Record<TicketStatus, { label: string; tone: BadgeTone }> = {
  OPEN: { label: 'Mới tạo', tone: 'info' },
  IN_REVIEW: { label: 'Đang xem xét', tone: 'brand' },
  NEEDS_INFO: { label: 'Chờ khách bổ sung', tone: 'warning' },
  APPROVED: { label: 'Đã duyệt', tone: 'success' },
  DONE: { label: 'Hoàn thành', tone: 'success' },
  REJECTED: { label: 'Từ chối', tone: 'danger' },
  CANCELLED: { label: 'Đã hủy / rút', tone: 'neutral' },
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
