// Kiểm tra biến môi trường khi khởi động: thiếu biến bắt buộc thì dừng ngay với thông báo rõ ràng,
// thay vì chạy được rồi mới lỗi ở lần đăng nhập đầu tiên.
const REQUIRED = ['MONGO_URI', 'ACCESS_TOKEN_SECRET']

export const validateEnv = (env = process.env) => {
  const missing = REQUIRED.filter((key) => !String(env[key] ?? '').trim())
  if (missing.length > 0) {
    throw new Error(`Thiếu biến môi trường bắt buộc: ${missing.join(', ')}`)
  }

  const warnings = []
  if (String(env.ACCESS_TOKEN_SECRET).length < 32) {
    warnings.push('ACCESS_TOKEN_SECRET nên dài tối thiểu 32 ký tự')
  }
  if (env.NODE_ENV === 'production') {
    if (!env.CLIENT_URL) warnings.push('Chưa đặt CLIENT_URL: CORS đang chỉ cho phép http://localhost:5173')
    if (!env.SEED_ADMIN_PASSWORD) warnings.push('Chưa đặt SEED_ADMIN_PASSWORD (chỉ cần khi chưa có tài khoản admin)')
    if (env.OTP_ENABLED !== 'false' && !env.BREVO_API_KEY && !env.SMTP_HOST) {
      warnings.push('OTP đang bật nhưng chưa cấu hình BREVO_API_KEY hoặc SMTP_HOST: không gửi được mã đăng nhập')
    }
  }
  return { warnings }
}
