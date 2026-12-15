import nodemailer from 'nodemailer'

const smtpTransporter = nodemailer.createTransport({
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

// Render chặn cổng SMTP (25 / 465 / 587) với web service gói Free, và cổng 25 với mọi gói.
// Có biến BREVO_API_KEY thì gửi qua HTTPS API của Brevo (cổng 443, dùng được ở mọi gói);
// không có thì gửi SMTP như cũ. SMTP_FROM phải là địa chỉ người gửi đã xác minh trên Brevo.
const parseSender = (from) => {
  const match = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(String(from ?? ''))
  return match
    ? { name: match[1].trim() || undefined, email: match[2].trim() }
    : { email: String(from ?? '').trim() }
}

const sendViaBrevo = async ({ from, to, subject, html }) => {
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': process.env.BREVO_API_KEY,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({
      sender: parseSender(from),
      to: [{ email: to }],
      subject,
      htmlContent: html,
    }),
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 300)
    throw new Error(`Brevo API ${response.status}: ${detail}`)
  }
  return response.json()
}

// Cùng giao diện sendMail như transporter của nodemailer nên emailService không phải đổi
const transporter = {
  sendMail: (message) =>
    process.env.BREVO_API_KEY ? sendViaBrevo(message) : smtpTransporter.sendMail(message),
}

export default transporter
