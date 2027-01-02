import nodemailer from 'nodemailer'

// Chỉ dùng cho SMTP fallback khi không đặt BREVO_API_KEY (gửi qua Brevo nằm ở services/mailSender.js).
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT) || 587,
  secure: process.env.SMTP_SECURE === 'true',
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
  // Mặc định của nodemailer rất dài (kết nối 2 phút, socket 10 phút): khi SMTP bị chặn hoặc treo,
  // mỗi lần gửi đứng hàng phút và job nhắc hạn (gửi tuần tự) kéo dài hàng giờ.
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 30_000,
})

export default transporter
