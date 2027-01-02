import { CUSTOMER_PROFILE_FIELDS } from '#services/customerProfileService.js'

export const TICKET_STATUS_LABELS = {
  OPEN: 'Mới tạo',
  IN_REVIEW: 'Đang xem xét',
  NEEDS_INFO: 'Chờ khách bổ sung',
  APPROVED: 'Đã duyệt',
  DONE: 'Hoàn thành',
  REJECTED: 'Từ chối',
  CANCELLED: 'Đã hủy / rút',
}

export const TICKET_STATUS_TRANSITIONS = {
  OPEN: ['IN_REVIEW', 'NEEDS_INFO', 'APPROVED', 'REJECTED', 'CANCELLED'],
  IN_REVIEW: ['NEEDS_INFO', 'APPROVED', 'REJECTED', 'CANCELLED'],
  NEEDS_INFO: ['IN_REVIEW', 'APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['DONE', 'CANCELLED'],
  DONE: [],
  REJECTED: [],
  CANCELLED: [],
}

export const SERVICE_TICKET_TYPES = new Set(['SERVICE_ADD', 'SERVICE_RENEW', 'SERVICE_CANCEL'])
export const EXECUTION_TICKET_TYPES = new Set([
  'PROFILE_CHANGE',
  'PROJECT_CREATE',
  'PROJECT_CANCEL',
  'SERVICE_ADD',
  'SERVICE_RENEW',
  'SERVICE_CANCEL',
])
export const INVOICE_PAYMENT_METHODS = new Set(['BANK_TRANSFER', 'CASH', 'OTHER'])
export const ACTIVE_PAYMENT_TICKET_STATUSES = ['OPEN', 'IN_REVIEW', 'NEEDS_INFO', 'APPROVED']
export const PROFILE_FIELD_SET = new Set(CUSTOMER_PROFILE_FIELDS)
export const FORBIDDEN_PROFILE_KEYS = new Set([
  'supportStaffIds',
  'username',
  'hashedPassword',
  'portalEnabled',
  'mustChangePassword',
  'lastLoginAt',
])

export const MAX_TICKET_ITEMS = 50
export const MAX_WEBSITE_DEV_FEE = 100_000_000_000

export const httpError = (statusCode, message) => {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
}

export const safeTrimmedString = (value) => {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'bigint') return String(value).trim()
  return ''
}
