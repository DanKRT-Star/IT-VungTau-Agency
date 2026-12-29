import AuditLog from '../models/AuditLog.js'
import logger from '#utils/logger.js'

const SENSITIVE_KEY = /password|pass|otp|token|secret|authorization|cookie|credential|cccd|taxcode/i
const MAX_AUDIT_DEPTH = 12

const sanitize = (value, seen = new WeakSet(), depth = 0) => {
  if (typeof value === 'string') return value.slice(0, 1000)
  if (!value || typeof value !== 'object' || value instanceof Date) return value
  if (typeof value.toHexString === 'function') return value.toHexString()
  if (depth >= MAX_AUDIT_DEPTH) return '[MAX_DEPTH]'
  if (seen.has(value)) return '[CIRCULAR]'
  seen.add(value)
  if (Array.isArray(value)) return value.map((item) => sanitize(item, seen, depth + 1))

  const source = typeof value.toObject === 'function' ? value.toObject() : value
  return Object.fromEntries(
    Object.entries(source).map(([key, entry]) => [
      key,
      SENSITIVE_KEY.test(key) ? '[REDACTED]' : sanitize(entry, seen, depth + 1),
    ])
  )
}

const toAuditValue = (value, seen = new WeakSet(), depth = 0) => {
  if (value == null || typeof value !== 'object') return value ?? null
  if (value instanceof Date) return value.toISOString()
  if (typeof value.toHexString === 'function') return value.toHexString()
  if (depth >= MAX_AUDIT_DEPTH) return '[MAX_DEPTH]'
  if (seen.has(value)) return '[CIRCULAR]'
  seen.add(value)
  if (Array.isArray(value)) return value.map((item) => toAuditValue(item, seen, depth + 1))

  const source = typeof value.toObject === 'function' ? value.toObject() : value
  return Object.fromEntries(
    Object.entries(source)
      .filter(([key]) => key !== '__v')
      .map(([key, entry]) => [key, toAuditValue(entry, seen, depth + 1)])
  )
}

const comparableAuditValue = (value) => {
  if (Array.isArray(value)) return value.map(comparableAuditValue)
  if (!value || typeof value !== 'object') return value

  if (
    value._id &&
    ['name', 'fullName', 'displayName'].some((key) => Object.hasOwn(value, key))
  ) {
    return value._id
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, comparableAuditValue(entry)])
  )
}

// Số định danh cá nhân / doanh nghiệp: chỉ lưu 4 ký tự cuối vào nhật ký (nhật ký không sửa / xóa được)
const MASKED_AUDIT_FIELDS = new Set(['cccd', 'taxCode'])

export const maskIdentifier = (value) => {
  if (value == null || value === '') return value ?? null
  const text = String(value)
  return text.length <= 4 ? '*'.repeat(text.length) : `${'*'.repeat(text.length - 4)}${text.slice(-4)}`
}

export const getAuditChanges = (before, after, fields) =>
  fields.flatMap((field) => {
    const previousValue = toAuditValue(before?.[field])
    const nextValue = toAuditValue(after?.[field])
    if (
      JSON.stringify(comparableAuditValue(previousValue)) ===
      JSON.stringify(comparableAuditValue(nextValue))
    ) {
      return []
    }

    if (MASKED_AUDIT_FIELDS.has(field)) {
      return [{ field, before: maskIdentifier(previousValue), after: maskIdentifier(nextValue) }]
    }
    return [{ field, before: previousValue, after: nextValue }]
  })

// Nhật ký đăng nhập thất bại tự xóa sau từng ấy ngày (các nhật ký khác giữ vĩnh viễn)
const FAILED_LOGIN_RETENTION_MS = 180 * 24 * 60 * 60 * 1000

export const recordAuditLog = async ({
  req,
  actorId = null,
  action,
  targetType,
  targetId = null,
  targetName,
  outcome = 'success',
  occurredAt = new Date(),
  summary,
  reason,
  details,
  session = null,
}) => {
  try {
    const doc = {
      actorId: actorId || req?.user?._id || null,
      action,
      targetType,
      targetId,
      targetName: targetName ? String(targetName).slice(0, 300) : undefined,
      outcome,
      occurredAt,
      expiresAt:
        outcome === 'failure' && String(action).startsWith('AUTH_')
          ? new Date(new Date(occurredAt).getTime() + FAILED_LOGIN_RETENTION_MS)
          : undefined,
      summary: summary ? String(summary).slice(0, 500) : undefined,
      reason: reason ? String(reason).slice(0, 1000) : undefined,
      details: details == null ? null : sanitize(details),
      request: req
        ? {
            ip: req.ip,
            userAgent: req.get?.('user-agent')?.slice(0, 500),
          }
        : undefined,
    }
    // Có session: nhật ký cùng transaction với dữ liệu, lỗi thì hủy cả hai
    if (session) await AuditLog.create([doc], { session })
    else await AuditLog.create(doc)
  } catch (error) {
    if (session) throw error
    logger.error('[AuditLog] Không thể ghi nhật ký kiểm toán:', error.message)
  }
}