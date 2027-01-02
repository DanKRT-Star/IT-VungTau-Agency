import { sendMail } from './mailSender.js'
import { APP_TIMEZONE } from '#utils/time.js'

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

const formatServiceItemName = (item) => {
  const pkgName = item.packageName || ''
  const service = item.serviceId

  const isDomain =
    service &&
    typeof service === 'object' &&
    (service.code === 'DOMAIN' || /tên miền|domain/i.test(service.name || ''))

  if (isDomain && !/^tên miền/i.test(pkgName.trim())) {
    return `Tên miền ${pkgName}`
  }
  return pkgName
}

const getUrgency = (daysRemaining) => {
  if (daysRemaining <= 0) return { label: 'Đã hết hạn', color: '#991b1b' }
  if (daysRemaining <= 3) return { label: 'KHẨN', color: '#dc2626' }
  if (daysRemaining <= 7) return { label: 'Sắp hết hạn', color: '#ea580c' }
  return { label: 'Nhắc hạn', color: '#1e293b' }
}

// Không còn được job nhắc hạn gọi (đã chuyển sang sendCustomerExpiringSummaryEmail).
// Giữ lại phòng khi nơi khác còn dùng; nếu không thì có thể xóa.
const sendExpirationEmail = async ({ customer, project, item, daysRemaining }) => {
  const renewalGross = item.sellingPrice * (1 + item.vatRate / 100) * item.duration
  const urgency = getUrgency(daysRemaining)
  const daysText = daysRemaining === 1 ? 'còn 1 ngày' : `còn ${daysRemaining} ngày`
  const displayName = formatServiceItemName(item)

  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
      <h2 style="color: ${urgency.color};">Thông báo sắp hết hạn dịch vụ (${daysText})</h2>
      <p>Xin chào <strong>${escapeHtml(customer.fullName)}</strong>,</p>
      <p>Gói dịch vụ thuộc dự án <strong>${escapeHtml(project.projectName)}</strong> sẽ hết hạn sau <strong>${daysRemaining} ngày</strong>:</p>
      <ul>
        <li><strong>Gói dịch vụ:</strong> ${escapeHtml(displayName)}</li>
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
    subject: `[${urgency.label} - ${daysText}] ${displayName} - ${project.projectName}`,
    html,
  })
}

// Mail tổng hợp gửi khách: mọi gói sắp hết hạn / đã quá hạn của khách, nhóm theo dự án
const sendCustomerExpiringSummaryEmail = async ({ customer, entries }) => {
  if (!customer?.email || !Array.isArray(entries) || entries.length === 0) return

  // Gom theo dự án, trong mỗi dự án sắp theo số ngày còn lại tăng dần
  const byProject = new Map()
  for (const entry of entries) {
    const key = String(entry.project._id)
    if (!byProject.has(key)) byProject.set(key, { project: entry.project, rows: [] })
    byProject.get(key).rows.push(entry)
  }
  const groups = [...byProject.values()]
  for (const group of groups) group.rows.sort((a, b) => a.daysRemaining - b.daysRemaining)
  groups.sort((a, b) => a.rows[0].daysRemaining - b.rows[0].daysRemaining)

  const minDays = Math.min(...entries.map((e) => e.daysRemaining))
  const urgency = getUrgency(minDays)
  const expiredCount = entries.filter((e) => e.daysRemaining <= 0).length

  let grandTotal = 0

  const projectsHtml = groups
    .map(({ project, rows }) => {
      let projectTotal = 0

      const rowsHtml = rows
        .map(({ item, daysRemaining, renewalPricing }) => {
          const rowUrgency = getUrgency(daysRemaining)
          const price = renewalPricing ?? item
          const renewalGross = price.sellingPrice * (1 + price.vatRate / 100) * item.duration
          projectTotal += renewalGross
          grandTotal += renewalGross

          const statusText =
            daysRemaining <= 0
              ? `Đã quá hạn ${Math.abs(daysRemaining)} ngày`
              : daysRemaining === 1
                ? 'Còn 1 ngày'
                : `Còn ${daysRemaining} ngày`

          const displayName = formatServiceItemName(item)

          return `
            <tr>
              <td style="padding: 8px; border: 1px solid #e2e8f0;">${escapeHtml(displayName)}</td>
              <td style="padding: 8px; border: 1px solid #e2e8f0;">
                <div style="color: ${rowUrgency.color}; font-weight: bold;">${statusText}</div>
                <div style="color: #64748b; font-size: 13px;">Hết hạn: ${formatDate(item.endDate)}</div>
              </td>
              <td style="padding: 8px; border: 1px solid #e2e8f0;">
                ${item.duration} ${item.durationUnit === 'YEAR' ? 'năm' : 'tháng'}
              </td>
              <td style="padding: 8px; border: 1px solid #e2e8f0;">${formatVND(renewalGross)}</td>
            </tr>`
        })
        .join('')

      return `
        <h3 style="margin: 20px 0 8px;">Dự án: ${escapeHtml(project.projectName)}</h3>
        <table style="border-collapse: collapse; width: 100%; font-size: 14px;">
          <thead>
            <tr style="background: #f8fafc; text-align: left;">
              <th style="padding: 8px; border: 1px solid #e2e8f0;">Gói dịch vụ</th>
              <th style="padding: 8px; border: 1px solid #e2e8f0;">Tình trạng</th>
              <th style="padding: 8px; border: 1px solid #e2e8f0;">Thời hạn gia hạn</th>
              <th style="padding: 8px; border: 1px solid #e2e8f0;">Chi phí dự kiến (gồm VAT)</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr style="background: #f8fafc; font-weight: bold;">
              <td colspan="3" style="padding: 8px; border: 1px solid #e2e8f0; text-align: right;">
                Tổng dự án (gồm VAT)
              </td>
              <td style="padding: 8px; border: 1px solid #e2e8f0;">
                ${formatVND(projectTotal)}
              </td>
            </tr>
          </tfoot>
        </table>`
    })
    .join('')

  const grandTotalHtml =
    groups.length > 1
      ? `
        <div style="margin-top: 16px; padding: 12px; background: #f8fafc; border: 1px solid #e2e8f0; text-align: right; font-size: 15px;">
          <strong>Tổng thanh toán (${entries.length} gói, gồm VAT):</strong>
          <span style="color: ${urgency.color}; font-weight: bold; margin-left: 8px;">${formatVND(grandTotal)}</span>
        </div>`
      : ''

  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
      <h2 style="color: ${urgency.color};">Thông báo dịch vụ sắp hết hạn / đã hết hạn (${entries.length} gói)</h2>
      <p>Xin chào <strong>${escapeHtml(customer.fullName)}</strong>,</p>
      <p>Dưới đây là tổng hợp các gói dịch vụ của bạn sắp hết hạn${expiredCount ? ' hoặc đã hết hạn' : ''}, theo từng dự án:</p>
      ${projectsHtml}
      ${grandTotalHtml}
      <p style="margin-top: 20px;">Vui lòng phản hồi email này để được hỗ trợ gia hạn kịp thời.</p>
    </div>
  `

  await sendMail({
    to: customer.email,
    subject: `[${urgency.label}] ${entries.length} gói dịch vụ sắp hết hạn / đã hết hạn của bạn`,
    html,
  })
}

const sendProjectPausedEmail = async ({ customer, project, expiredItems }) => {
  const rows = expiredItems
    .map(
      (item) =>
        `<li><strong>${escapeHtml(formatServiceItemName(item))}</strong> – đã hết hạn ngày ${formatDate(item.endDate)}</li>`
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

const sendCompanyExpiringSummaryEmail = async ({ to, items }) => {
  if (!to || !Array.isArray(items) || items.length === 0) return

  const rowsHtml = items
    .map(({ project, item, daysRemaining, dueMilestone, alreadyNotified, renewalPricing }) => {
      const urgency = getUrgency(daysRemaining)
      const price = renewalPricing ?? item
      const renewalGross = price.sellingPrice * (1 + price.vatRate / 100) * item.duration
      const customerName = escapeHtml(project.customerId?.fullName || '-')
      const projectName = escapeHtml(project.projectName)
      const displayName = formatServiceItemName(item)
      const deadlineText =
        daysRemaining <= 0
          ? `Quá hạn ${Math.abs(daysRemaining)} ngày`
          : dueMilestone
            ? `Còn ${daysRemaining} ngày (mốc ${dueMilestone}d)`
            : `Còn ${daysRemaining} ngày (EXPIRING_SOON)`

      const statusBadge =
        item.status === 'EXPIRED'
          ? `<div style="color: #991b1b; font-weight: bold;">EXPIRED</div>`
          : ''

      const notifiedHtml = alreadyNotified
        ? `<span style="color: #16a34a; font-weight: bold;">Đã nhắc</span>`
        : `<span style="color: #ea580c; font-weight: bold;">Chưa nhắc</span>`

      return `
        <tr>
          <td style="padding: 8px; border: 1px solid #e2e8f0;">
            <div><strong>${projectName}</strong></div>
            <div style="color: #64748b; font-size: 13px;">KH: ${customerName}</div>
          </td>
          <td style="padding: 8px; border: 1px solid #e2e8f0;">
            <div>${escapeHtml(displayName)}</div>
            ${statusBadge}
          </td>
          <td style="padding: 8px; border: 1px solid #e2e8f0;">
            <div style="color: ${urgency.color}; font-weight: bold;">${deadlineText}</div>
            <div style="color: #64748b; font-size: 13px;">Hết hạn: ${formatDate(item.endDate)}</div>
          </td>
          <td style="padding: 8px; border: 1px solid #e2e8f0;">${notifiedHtml}</td>
          <td style="padding: 8px; border: 1px solid #e2e8f0;">${formatVND(renewalGross)}</td>
        </tr>
      `
    })
    .join('')

  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
      <h2>Bảng tổng hợp gói dịch vụ sắp hết hạn &amp; đã hết hạn (${items.length} gói)</h2>
      <table style="border-collapse: collapse; width: 100%; font-size: 14px;">
        <thead>
          <tr style="background: #f8fafc; text-align: left;">
            <th style="padding: 8px; border: 1px solid #e2e8f0;">Dự án &amp; Khách hàng</th>
            <th style="padding: 8px; border: 1px solid #e2e8f0;">Gói dịch vụ</th>
            <th style="padding: 8px; border: 1px solid #e2e8f0;">Hạn &amp; Ngày hết hạn</th>
            <th style="padding: 8px; border: 1px solid #e2e8f0;">Đã nhắc khách</th>
            <th style="padding: 8px; border: 1px solid #e2e8f0;">Gia hạn dự kiến</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  `

  await sendMail({
    to,
    subject: `[Tổng hợp hết hạn / sắp hết hạn] ${items.length} gói dịch vụ`,
    html,
  })
}

// Mail OTP đăng nhập (xác thực 2 bước)
const sendLoginOtpEmail = async ({ to, displayName, otp, ttlSeconds }) => {
  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
      <h2>Mã xác thực đăng nhập</h2>
      <p>Xin chào <strong>${escapeHtml(displayName)}</strong>,</p>
      <p>Mã OTP để hoàn tất đăng nhập của bạn là:</p>
      <p style="font-size: 32px; font-weight: bold; letter-spacing: 8px; margin: 16px 0;">${escapeHtml(otp)}</p>
      <p>Mã có hiệu lực trong <strong>${ttlSeconds} giây</strong> và chỉ dùng được một lần.</p>
      <p style="color: #64748b; font-size: 13px;">Nếu bạn không thực hiện đăng nhập này, hãy bỏ qua email và đổi mật khẩu ngay. Tuyệt đối không chia sẻ mã này cho bất kỳ ai.</p>
    </div>
  `

  await sendMail({
    to,
    subject: 'Mã xác thực đăng nhập của bạn',
    html,
  })
}

export {
  sendLoginOtpEmail,
  sendExpirationEmail,
  sendCustomerExpiringSummaryEmail,
  sendProjectPausedEmail,
  sendCompanyExpiringSummaryEmail,
}