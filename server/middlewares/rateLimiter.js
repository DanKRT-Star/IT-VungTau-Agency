import { rateLimit, ipKeyGenerator } from 'express-rate-limit'
import { StatusCodes } from 'http-status-codes'
import { fail } from '#utils/response.js'

const WINDOW_MS = 15 * 60 * 1000
export const SIGNIN_MAX_FAILS_PER_ACCOUNT = 10 // mỗi cặp (IP, tài khoản)
export const SIGNIN_MAX_FAILS_PER_USERNAME = 20 // mỗi tài khoản, từ mọi IP (không phụ thuộc IP / X-Forwarded-For)
export const SIGNIN_MAX_FAILS_PER_IP = 30 // mỗi IP, mọi tài khoản (văn phòng dùng chung một IP nên để rộng hơn)

const baseOptions = {
  windowMs: WINDOW_MS,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  // Chỉ đếm lần thất bại (status >= 400); đăng nhập đúng không bị tính
  skipSuccessfulRequests: true,
  handler: (req, res) =>
    fail(
      res,
      StatusCodes.TOO_MANY_REQUESTS,
      'Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.'
    ),
}

const accountKey = (req) =>
  String(req.body?.username ?? '')
    .trim()
    .toLowerCase()
    .slice(0, 100)

const accountScope = (req) =>
  String(req.baseUrl || '').startsWith('/api/v1/portal/') ? 'customer' : 'user'

// Lưu trong bộ nhớ của process: mất khi restart và không dùng chung giữa nhiều instance.
// Khi chạy nhiều instance, thay bằng store dùng chung (vd rate-limit-redis) qua tùy chọn `store`.
export const signInLimiter = [
  rateLimit({
    ...baseOptions,
    limit: SIGNIN_MAX_FAILS_PER_IP,
    keyGenerator: (req) => ipKeyGenerator(req.ip),
  }),
  rateLimit({
    ...baseOptions,
    limit: SIGNIN_MAX_FAILS_PER_ACCOUNT,
    keyGenerator: (req) => `${accountScope(req)}|${ipKeyGenerator(req.ip)}|${accountKey(req)}`,
  }),
  // Chặn dò mật khẩu một tài khoản dù kẻ tấn công đổi IP liên tục (giả X-Forwarded-For, botnet...).
  // Đánh đổi: người lạ có thể cố tình khóa tạm một tài khoản trong 15 phút, nên ngưỡng đặt cao hơn mức từng IP.
  rateLimit({
    ...baseOptions,
    limit: SIGNIN_MAX_FAILS_PER_USERNAME,
    keyGenerator: (req) => `${accountScope(req)}|${accountKey(req)}`,
  }),
]

// Chống dò / spam endpoint làm mới phiên. Chỉ đếm lần thất bại (thiếu cookie, token sai, hết hạn).
export const refreshLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: 100,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => ipKeyGenerator(req.ip),
  handler: (req, res) =>
    fail(
      res,
      StatusCodes.TOO_MANY_REQUESTS,
      'Quá nhiều yêu cầu làm mới phiên đăng nhập. Vui lòng thử lại sau.'
    ),
})

// ---------------------------------------------------------------------------
// Xác thực 2 bước (OTP). Ngoài giới hạn 5 lần sai / challenge ở DB, thêm giới hạn theo IP.
// ---------------------------------------------------------------------------
export const OTP_VERIFY_MAX_FAILS_PER_IP = 30 // mọi challenge, văn phòng chung IP nên để rộng
export const OTP_VERIFY_MAX_FAILS_PER_CHALLENGE = 10 // cặp (IP, challenge)
export const OTP_RESEND_MAX_PER_IP = 20
export const OTP_RESEND_MAX_PER_CHALLENGE = 5

const challengeKey = (req) =>
  String(req.body?.challengeToken ?? 'none').slice(0, 64)

const otpVerifyOptions = {
  windowMs: WINDOW_MS,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true, // chỉ đếm lần nhập sai
  handler: (req, res) =>
    fail(
      res,
      StatusCodes.TOO_MANY_REQUESTS,
      'Nhập mã OTP sai quá nhiều lần. Vui lòng thử lại sau 15 phút.'
    ),
}

export const otpVerifyLimiter = [
  rateLimit({
    ...otpVerifyOptions,
    limit: OTP_VERIFY_MAX_FAILS_PER_IP,
    keyGenerator: (req) => ipKeyGenerator(req.ip),
  }),
  rateLimit({
    ...otpVerifyOptions,
    limit: OTP_VERIFY_MAX_FAILS_PER_CHALLENGE,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${challengeKey(req)}`,
  }),
]

// Gửi lại OTP: mỗi request thành công đều gửi một email nên đếm TẤT CẢ request (không skipSuccessfulRequests)
const otpResendOptions = {
  windowMs: WINDOW_MS,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (req, res) =>
    fail(
      res,
      StatusCodes.TOO_MANY_REQUESTS,
      'Yêu cầu gửi lại mã quá nhiều lần. Vui lòng thử lại sau 15 phút.'
    ),
}

export const otpResendLimiter = [
  rateLimit({
    ...otpResendOptions,
    limit: OTP_RESEND_MAX_PER_IP,
    keyGenerator: (req) => ipKeyGenerator(req.ip),
  }),
  rateLimit({
    ...otpResendOptions,
    limit: OTP_RESEND_MAX_PER_CHALLENGE,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${challengeKey(req)}`,
  }),
]

// ---------------------------------------------------------------------------
// Giới hạn chung cho API đã đăng nhập (đặt SAU protectedRoute nên có req.user), tính theo người dùng.
// ---------------------------------------------------------------------------
const userKey = (req) => {
  if (req.customer?._id) return `c|${req.customer._id}`
  if (req.user?._id) return `u|${req.user._id}`
  return ipKeyGenerator(req.ip)
}

export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: userKey,
  handler: (req, res) =>
    fail(res, StatusCodes.TOO_MANY_REQUESTS, 'Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.'),
})

// Endpoint nặng (xuất Excel, KPI, thống kê tổng quan): chặt hơn nhiều
export const heavyLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: userKey,
  handler: (req, res) =>
    fail(res, StatusCodes.TOO_MANY_REQUESTS, 'Yêu cầu báo cáo quá nhiều lần. Vui lòng thử lại sau 1 phút.'),
})

// Đồng bộ giới hạn gửi tin nhắn REST với Socket.io (15 tin / 10 giây theo tài khoản)
export const chatSendLimiter = rateLimit({
  windowMs: 10 * 1000,
  limit: 15,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: userKey,
  handler: (req, res) =>
    fail(res, StatusCodes.TOO_MANY_REQUESTS, 'Bạn gửi tin quá nhanh, vui lòng chờ vài giây.'),
})

// Giới hạn chặt các endpoint yêu cầu nhập lại mật khẩu hiện tại (đổi mật khẩu, tắt 2FA)
export const PASSWORD_CHECK_MAX_FAILS_PER_USER = 10

export const passwordCheckLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: PASSWORD_CHECK_MAX_FAILS_PER_USER,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: userKey,
  handler: (req, res) =>
    fail(
      res,
      StatusCodes.TOO_MANY_REQUESTS,
      'Nhập sai mật khẩu quá nhiều lần. Vui lòng thử lại sau 15 phút.'
    ),
})

// ---------------------------------------------------------------------------
// Bộ đếm trong bộ nhớ cho phát hành OTP (chặn lách cooldown/resend qua /signin)
// và khóa nhập sai OTP theo tài khoản (độc lập với challengeToken).
// ---------------------------------------------------------------------------
export const OTP_ISSUE_MAX_PER_ACCOUNT = 5
export const OTP_ISSUE_MAX_PER_IP = 20
export const OTP_VERIFY_MAX_FAILS_PER_ACCOUNT = 10
const MAX_OTP_BUCKETS = 10_000

const otpIssueAccountBuckets = new Map()
const otpIssueIpBuckets = new Map()
const otpVerifyAccountBuckets = new Map()

const pruneBuckets = (map, now, windowMs) => {
  if (map.size < MAX_OTP_BUCKETS) return
  for (const [key, entry] of map.entries()) {
    if (now - entry.windowStart >= windowMs) {
      map.delete(key)
    }
  }
  if (map.size >= MAX_OTP_BUCKETS) {
    const oldestKey = map.keys().next().value
    if (oldestKey !== undefined) map.delete(oldestKey)
  }
}

const getActiveBucket = (map, key, now, windowMs) => {
  const entry = map.get(key)
  if (!entry || now - entry.windowStart >= windowMs) {
    return null
  }
  return entry
}

export const consumeOtpIssueLimit = ({
  principalType,
  userId,
  ip,
  cooldownMs = 0,
  now = Date.now(),
}) => {
  const acctKey = `${principalType}|${String(userId)}`
  const ipKey = ipKeyGenerator(ip || 'unknown')
  const acctBucket = getActiveBucket(otpIssueAccountBuckets, acctKey, now, WINDOW_MS)
  const ipBucket = getActiveBucket(otpIssueIpBuckets, ipKey, now, WINDOW_MS)

  if (acctBucket && cooldownMs > 0 && acctBucket.lastIssuedAt) {
    const remainingMs = acctBucket.lastIssuedAt + cooldownMs - now
    if (remainingMs > 0) {
      return {
        ok: false,
        retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
        reason: 'cooldown',
      }
    }
  }
  if (acctBucket && acctBucket.count >= OTP_ISSUE_MAX_PER_ACCOUNT) {
    return {
      ok: false,
      retryAfterSeconds: Math.max(1, Math.ceil((acctBucket.windowStart + WINDOW_MS - now) / 1000)),
      reason: 'account_limit',
    }
  }
  if (ipBucket && ipBucket.count >= OTP_ISSUE_MAX_PER_IP) {
    return {
      ok: false,
      retryAfterSeconds: Math.max(1, Math.ceil((ipBucket.windowStart + WINDOW_MS - now) / 1000)),
      reason: 'ip_limit',
    }
  }

  pruneBuckets(otpIssueAccountBuckets, now, WINDOW_MS)
  pruneBuckets(otpIssueIpBuckets, now, WINDOW_MS)

  const prevAcctLastIssuedAt = acctBucket?.lastIssuedAt ?? null
  const nextAcct = acctBucket
    ? { ...acctBucket, count: acctBucket.count + 1, lastIssuedAt: now }
    : { windowStart: now, count: 1, lastIssuedAt: now }
  const nextIp = ipBucket
    ? { ...ipBucket, count: ipBucket.count + 1 }
    : { windowStart: now, count: 1 }

  otpIssueAccountBuckets.set(acctKey, nextAcct)
  otpIssueIpBuckets.set(ipKey, nextIp)

  return {
    ok: true,
    refund: () => {
      const curAcct = otpIssueAccountBuckets.get(acctKey)
      if (curAcct && curAcct.windowStart === nextAcct.windowStart) {
        if (curAcct.count <= 1) otpIssueAccountBuckets.delete(acctKey)
        else {
          curAcct.count -= 1
          if (curAcct.lastIssuedAt === now) curAcct.lastIssuedAt = prevAcctLastIssuedAt
        }
      }
      const curIp = otpIssueIpBuckets.get(ipKey)
      if (curIp && curIp.windowStart === nextIp.windowStart) {
        if (curIp.count <= 1) otpIssueIpBuckets.delete(ipKey)
        else curIp.count -= 1
      }
    },
  }
}

export const isOtpVerifyAccountBlocked = (principalType, userId, now = Date.now()) => {
  const key = `${principalType}|${String(userId)}`
  const bucket = getActiveBucket(otpVerifyAccountBuckets, key, now, WINDOW_MS)
  return Boolean(bucket && bucket.count >= OTP_VERIFY_MAX_FAILS_PER_ACCOUNT)
}

export const recordOtpVerifyAccountFailure = (principalType, userId, now = Date.now()) => {
  const key = `${principalType}|${String(userId)}`
  pruneBuckets(otpVerifyAccountBuckets, now, WINDOW_MS)
  const bucket = getActiveBucket(otpVerifyAccountBuckets, key, now, WINDOW_MS)
  const next = bucket ? { ...bucket, count: bucket.count + 1 } : { windowStart: now, count: 1 }
  otpVerifyAccountBuckets.set(key, next)
  return next.count
}

export const clearOtpVerifyAccountFailures = (principalType, userId) => {
  otpVerifyAccountBuckets.delete(`${principalType}|${String(userId)}`)
}
