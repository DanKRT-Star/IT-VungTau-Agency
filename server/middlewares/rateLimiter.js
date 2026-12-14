import { rateLimit, ipKeyGenerator } from 'express-rate-limit'
import { StatusCodes } from 'http-status-codes'
import { fail } from '#utils/response.js'

const WINDOW_MS = 15 * 60 * 1000
export const SIGNIN_MAX_FAILS_PER_ACCOUNT = 10 // mỗi cặp (IP, tài khoản)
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
    keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${accountKey(req)}`,
  }),
]
