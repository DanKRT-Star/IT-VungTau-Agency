import type { AuditLog, AuditLogFilters } from '../types/auditLog'

export const AUDIT_PAGE_SIZE = 25

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Chưa thanh toán',
  UNPAID: 'Chưa thanh toán',
  VOID: 'Đã hủy',
  PAID: 'Đã thanh toán',
}

export const FIELD_LABELS: Record<string, string> = {
  fullName: 'Họ tên',
  phone: 'Điện thoại',
  email: 'Email',
  address: 'Địa chỉ',
  name: 'Tên',
  taxCode: 'Mã số thuế',
  supporterId: 'Người hỗ trợ',
  serviceIds: 'Dịch vụ',
  description: 'Mô tả',
  packages: 'Các gói',
  vendorId: 'Nhà cung cấp',
  packageName: 'Tên gói',
  costPrice: 'Giá vốn',
  sellingPrice: 'Giá bán',
  vatRate: 'VAT',
  unitPeriod: 'Chu kỳ',
  note: 'Ghi chú',
  projectName: 'Tên dự án',
  customerId: 'Mã khách hàng',
  websiteDevFee: 'Phí làm web',
  discount: 'Giảm giá',
  code: 'Mã dịch vụ',
  itemCount: 'Số gói dịch vụ',
  durationAdded: 'Thời lượng gia hạn',
  durationUnit: 'Đơn vị thời lượng',
  previousEndDate: 'Ngày hết hạn cũ',
  newEndDate: 'Ngày hết hạn mới',
  effectiveEndDate: 'Ngày kết thúc hiệu lực',
  endDate: 'Ngày hết hạn',
  addedTotal: 'Số tiền tăng thêm',
  cancelAtEnd: 'Hủy khi hết hạn',
  username: 'Tên đăng nhập',
  portalEnabled: 'Trạng thái cổng khách hàng',
  revokedSessions: 'Số phiên đã thu hồi',
  principalType: 'Loại tài khoản',
  ticketNumber: 'Mã ticket',
  isInternalNote: 'Ghi chú nội bộ',
  syncedUnpaidInvoices: 'Hóa đơn chưa thu đã đồng bộ',
  role: 'Vai trò',
  displayName: 'Tên hiển thị',
  isActive: 'Trạng thái tài khoản',
  startDate: 'Ngày bắt đầu',
  duration: 'Thời lượng',
  status: 'Trạng thái',
  customerType: 'Loại khách hàng',
  cccd: 'CCCD',
  representativeName: 'Người đại diện',
  representativePhone: 'SĐT người đại diện',
}

export const TARGET_LABELS: Record<string, string> = {
  User: 'Tài khoản',
  Customer: 'Khách hàng',
  Vendor: 'Nhà cung cấp',
  Supporter: 'Người hỗ trợ',
  Service: 'Dịch vụ',
  Project: 'Dự án',
  Workspace: 'Workspace',
  RecurringTarget: 'Chỉ tiêu định kỳ',
  Invoice: 'Hóa đơn',
  PaymentTransaction: 'Giao dịch SePay',
  Ticket: 'Ticket',
}

export const formatAuditValue = (value: unknown): string => {
  if (value == null || value === '') return '-'
  if (typeof value === 'boolean') return value ? 'Có' : 'Không'
  if (Array.isArray(value)) return value.map(formatAuditValue).join(', ')
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    const name = record.displayName ?? record.fullName ?? record.name ?? record.packageName
    if (name) return String(name)
    return Object.entries(record)
      .filter(([key]) => !['_id', 'id', '__v', 'createdAt', 'updatedAt'].includes(key))
      .map(([key, entry]) => `${FIELD_LABELS[key] || key}: ${formatAuditValue(entry)}`)
      .join('; ')
  }
  return String(value)
}

export const getAuditChangeLines = (log: AuditLog): string[] => {
  const details = log.details
  if (!details) return []

  if (log.action === 'INVOICE_PAYMENT_STATUS_UPDATE') {
    const previousStatus = String(details.before || '')
    const nextStatus = String(details.after || '')
    return [
      `Trạng thái thanh toán: ${
        PAYMENT_STATUS_LABELS[previousStatus] || formatAuditValue(details.before)
      } → ${PAYMENT_STATUS_LABELS[nextStatus] || formatAuditValue(details.after)}`,
    ]
  }

  if (Array.isArray(details.changes)) {
    return details.changes.map((change) => {
      if (change && typeof change === 'object' && !Array.isArray(change)) {
        const entry = change as Record<string, unknown>
        if (typeof entry.field === 'string') {
          const label = FIELD_LABELS[entry.field] || entry.field
          return `${label}: ${formatAuditValue(entry.before)} → ${formatAuditValue(entry.after)}`
        }
      }
      return formatAuditValue(change)
    })
  }

  const fields = details.changedFields ?? details.updatedFields ?? details.fields
  if (Array.isArray(fields)) {
    return fields.map((field) => {
      const name = String(field)
      return FIELD_LABELS[name] || name
    })
  }

  return Object.entries(details)
    .filter(([key]) => !['packageId', 'serviceId', 'itemId'].includes(key))
    .map(([key, value]) => `${FIELD_LABELS[key] || key}: ${formatAuditValue(value)}`)
}

export const formatAuditActor = (actor: AuditLog['actorId']): string => {
  if (!actor) return 'Hệ thống / Không xác định'
  if (typeof actor === 'string') return actor
  return `${actor.displayName} (${actor.username})`
}

export const formatAuditTargetName = (log: AuditLog): string => {
  if (log.targetName) return log.targetName
  if (!log.details) return log.targetId || '-'
  for (const key of [
    'targetName',
    'projectName',
    'packageName',
    'displayName',
    'fullName',
    'name',
    'username',
  ]) {
    const value = log.details[key]
    if (typeof value === 'string' && value) return value
  }
  return log.targetId || '-'
}

export const toAuditLogFilters = (
  action: string,
  outcome: '' | 'success' | 'failure',
  query: string,
  page: number
): AuditLogFilters => ({
  page,
  pageSize: AUDIT_PAGE_SIZE,
  ...(query.trim() ? { q: query.trim() } : {}),
  ...(action ? { action } : {}),
  ...(outcome ? { outcome } : {}),
})

export const getAuditActionTone = (action: string): string => {
  if (action.includes('UNDO')) return 'bg-primary'
  if (/(_DELETE|_REMOVE|_DEACTIVATE|_CANCEL|_LOCK)$/.test(action)) return 'bg-danger'
  if (/(_CREATE|_ADD|_GRANT|_UNLOCK)$/.test(action)) return 'bg-success'
  if (action.endsWith('_UPDATE')) return 'bg-warning'
  if (action.endsWith('_RENEW')) return 'bg-primary'
  if (action.startsWith('AUTH_')) return 'bg-special'
  return 'bg-success'
}