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
