import { sendMail } from '#services/mailSender.js'
import { APP_TIMEZONE } from '#utils/time.js'

// Tên khách hàng / dự án / gói do nhân viên nhập tay: phải escape trước khi đưa vào HTML,
// nếu không ký tự như < > & có thể phá bố cục mail hoặc chèn liên kết lạ gửi tới khách.
const escapeHtml = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]
  )

const formatVND = (amount) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount)

const formatDate = (date) =>
  new Date(date).toLocaleDateString('vi-VN', {
    timeZone: APP_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })

// Mốc càng gần thì giọng văn càng khẩn
const getUrgency = (daysRemaining) => {
  if (daysRemaining <= 3) return { label: 'KHẨN', color: '#dc2626' }
  if (daysRemaining <= 7) return { label: 'Sắp hết hạn', color: '#ea580c' }
  return { label: 'Nhắc hạn', color: '#1e293b' }
}

const sendExpirationEmail = async ({ customer, project, item, daysRemaining }) => {
  const renewalGross = item.sellingPrice * (1 + item.vatRate / 100) * item.duration
  const urgency = getUrgency(daysRemaining)
  const daysText = daysRemaining === 1 ? 'còn 1 ngày' : `còn ${daysRemaining} ngày`

  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
      <h2 style="color: ${urgency.color};">Thông báo sắp hết hạn dịch vụ (${daysText})</h2>
      <p>Xin chào <strong>${escapeHtml(customer.fullName)}</strong>,</p>
      <p>Gói dịch vụ thuộc dự án <strong>${escapeHtml(project.projectName)}</strong> sẽ hết hạn sau <strong>${daysRemaining} ngày</strong>:</p>
      <ul>
        <li><strong>Gói dịch vụ:</strong> ${escapeHtml(item.packageName)}</li>
        <li><strong>Ngày đăng ký:</strong> ${formatDate(item.startDate)}</li>
        <li><strong>Ngày hết hạn:</strong> ${formatDate(item.endDate)}</li>
        <li><strong>Thời hạn gia hạn:</strong> ${item.duration} ${item.durationUnit === 'YEAR' ? 'năm' : 'tháng'}</li>
        <li><strong>Chi phí dự kiến (gồm VAT ${item.vatRate}%):</strong> ${formatVND(renewalGross)}</li>
      </ul>
      <p>Vui lòng phản hồi email này để được hỗ trợ gia hạn kịp thời.</p>
    </div>
  `

  await sendMail({
    to: customer.email,
    subject: `[${urgency.label} - ${daysText}] ${item.packageName} - ${project.projectName}`,
    html,
  })
}

const sendProjectPausedEmail = async ({ customer, project, expiredItems }) => {
  const rows = expiredItems
    .map(
      (item) =>
        `<li><strong>${escapeHtml(item.packageName)}</strong> – đã hết hạn ngày ${formatDate(item.endDate)}</li>`
    )
    .join('')

  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
      <h2 style="color: #dc2626;">Dự án tạm dừng do dịch vụ hết hạn</h2>
      <p>Xin chào <strong>${escapeHtml(customer.fullName)}</strong>,</p>
      <p>Dự án <strong>${escapeHtml(project.projectName)}</strong> đã được chuyển sang trạng thái <strong>tạm dừng</strong> vì các gói dịch vụ sau đã hết hạn:</p>
      <ul>${rows}</ul>
      <p>Vui lòng phản hồi email này để được hỗ trợ gia hạn. Sau khi gia hạn, dự án sẽ được kích hoạt lại. Nếu bạn không còn nhu cầu sử dụng, hãy báo để chúng tôi xác nhận hủy gói.</p>
    </div>
  `

  await sendMail({
    to: customer.email,
    subject: `[Tạm dừng] Dự án ${project.projectName} có dịch vụ hết hạn`,
    html,
  })
}

export { sendExpirationEmail, sendProjectPausedEmail }