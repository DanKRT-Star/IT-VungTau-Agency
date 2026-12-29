import crypto from 'crypto'

export const OTP_LENGTH = 6
export const OTP_TTL_MS = 60 * 1000 // OTP sống 60 giây
export const OTP_MAX_ATTEMPTS = 5 // nhập sai tối đa 5 lần cho mỗi challenge
export const OTP_RESEND_COOLDOWN_MS = 30 * 1000 // chờ 30s mới được gửi lại
export const OTP_MAX_RESENDS = 3

// Đặt OTP_ENABLED=false để tắt 2FA khẩn cấp (vd SMTP/Brevo hỏng, admin không đăng nhập được)
export const isOtpEnabled = () => process.env.OTP_ENABLED !== 'false'

const getSecret = () => {
  if (process.env.OTP_SECRET) return process.env.OTP_SECRET
  if (!process.env.ACCESS_TOKEN_SECRET) {
    throw new Error('Thiếu OTP_SECRET hoặc ACCESS_TOKEN_SECRET')
  }
  // Tách khóa riêng bằng HMAC để không dùng trực tiếp nguyên bản ACCESS_TOKEN_SECRET khi chưa đặt OTP_SECRET
  return crypto
    .createHmac('sha256', process.env.ACCESS_TOKEN_SECRET)
    .update('otp-hmac-key')
    .digest()
}

// randomInt dùng CSPRNG, không dùng Math.random
export const generateOtp = () =>
  String(crypto.randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, '0')

export const generateChallengeToken = () => crypto.randomBytes(32).toString('hex')

export const hashChallengeToken = (token) =>
  crypto.createHash('sha256').update(String(token)).digest('hex')

// OTP chỉ có 1 triệu khả năng nên phải dùng HMAC có khóa bí mật của server (SHA-256 trần dò ngược được ngay)
export const hashOtp = (otp, tokenHash) =>
  crypto.createHmac('sha256', getSecret()).update(`${tokenHash}:${otp}`).digest('hex')

export const verifyOtpHash = (otp, tokenHash, expectedHash) => {
  const actual = Buffer.from(hashOtp(otp, tokenHash), 'hex')
  const expected = Buffer.from(String(expectedHash), 'hex')
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
}

export const maskEmail = (email) => {
  const [local = '', domain = ''] = String(email).split('@')
  const visible = local.slice(0, 2)
  return `${visible}${'*'.repeat(Math.max(local.length - 2, 1))}@${domain}`
}