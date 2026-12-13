// Gửi email.
// • Có BREVO_API_KEY: gửi qua API HTTPS của Brevo (cổng 443). Dùng cách này trên Render gói free,
//   vì Render chặn kết nối SMTP (cổng 25, 465, 587) ở gói free.
// • Không có BREVO_API_KEY: dùng SMTP (nodemailer, config/mailer.js) như cũ, tiện cho chạy local.

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email'
const REQUEST_TIMEOUT_MS = 15_000

const getSender = () => ({
  email: process.env.MAIL_FROM_EMAIL || process.env.SMTP_FROM || process.env.SMTP_USER,
  name: process.env.MAIL_FROM_NAME || 'Quản lý Dịch vụ',
})

const sendViaBrevo = async ({ to, subject, html }, sender) => {
  const response = await fetch(BREVO_URL, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'api-key': process.env.BREVO_API_KEY,
    },
    body: JSON.stringify({
      sender,
      to: [{ email: to }],
      subject,
      htmlContent: html,
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })

  if (!response.ok) {
    let detail = ''
    try {
      const body = await response.json()
      detail = body?.message || JSON.stringify(body)
    } catch {
      // không đọc được nội dung lỗi
    }
    throw new Error(`Brevo trả lỗi ${response.status}${detail ? `: ${detail}` : ''}`)
  }
  return response.json()
}

export const sendMail = async ({ to, subject, html }) => {
  const sender = getSender()
  if (!sender.email) {
    throw new Error('Thiếu địa chỉ người gửi: đặt MAIL_FROM_EMAIL (hoặc SMTP_FROM / SMTP_USER)')
  }

  if (process.env.BREVO_API_KEY) {
    return sendViaBrevo({ to, subject, html }, sender)
  }

  const { default: transporter } = await import('#config/mailer.js')
  return transporter.sendMail({
    from: `"${sender.name}" <${sender.email}>`,
    to,
    subject,
    html,
  })
}