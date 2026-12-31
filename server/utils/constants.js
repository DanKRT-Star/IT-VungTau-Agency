// Hằng số dùng chung toàn backend. Giá trị lưu trong DB (enum) nằm ở đây để model, controller và job
// luôn khớp nhau.

// Role chỉ còn là chức danh + mẫu quyền; danh sách nằm ở một chỗ duy nhất: domain/permissions.js (ROLE_PRESETS)
export { ROLES as USER_ROLES, STAFF_ROLES } from '#domain/permissions.js'

export const PROJECT_STATUSES = ['DRAFT', 'ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED']
export const PROJECT_STATUS_LABELS = {
  DRAFT: 'Chờ thanh toán',
  ACTIVE: 'Đang hoạt động',
  PAUSED: 'Tạm dừng',
  COMPLETED: 'Hoàn thành',
  CANCELLED: 'Đã hủy',
}
export const SERVICE_ITEM_STATUSES = [
  'PENDING_PAYMENT',
  'ACTIVE',
  'EXPIRING_SOON',
  'EXPIRED',
  'RENEWED',
  'CANCELLED',
]
export const DURATION_UNITS = ['MONTH', 'YEAR']

export const DEFAULT_VAT_RATE = 8
export const MAX_RENEW_DURATION = 120 // số tháng / năm tối đa cho một lần gia hạn

export const MIN_PASSWORD_LENGTH = 8
export const MAX_PASSWORD_BYTES = 72 // bcrypt chỉ xử lý tối đa 72 byte
export const BCRYPT_COST = 10
export const ACCESS_TOKEN_TTL = '15m'

export const SYSTEM_ACTOR_NAME = 'Hệ thống' // tên người thực hiện khi thao tác do hệ thống tự chạy
