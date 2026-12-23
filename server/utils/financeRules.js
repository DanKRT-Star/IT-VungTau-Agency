import { getMonthPeriodKey } from '#utils/periodKey.js'

// Quy tắc khóa sổ theo tháng (giờ Việt Nam). Muốn đổi chính sách thì sửa ở đây.
export const isPastMonth = (date, now = new Date()) =>
  getMonthPeriodKey(date) < getMonthPeriodKey(now)

export const isAdminUser = (user) => user?.role === 'admin'

// Trả { status, message } nếu không được sửa, ngược lại null.
export const getFinancialEditBlock = ({
  user,
  events,
  invoices,
  adjustedInvoiceIds,
  removedItemIds,
  addsItems,
  customerChanged,
  financialChanged,
  now = new Date(),
}) => {
  const initial = events.find((ev) => ev.eventType === 'SALE' && ev.isInitial)
  if (addsItems && initial && isPastMonth(initial.occurredAt, now)) {
    return {
      status: 400,
      message:
        'Dự án thuộc tháng trước: không thêm gói ở màn hình sửa (sẽ ghi lùi doanh thu). Hãy dùng "+ Thêm gói mới".',
    }
  }
  const isLocked = (inv) => inv.paymentStatus === 'PAID' || adjustedInvoiceIds.has(String(inv._id))
  if (customerChanged && invoices.some(isLocked)) {
    return {
      status: 400,
      message: 'Dự án có hóa đơn đã thanh toán đứng tên khách cũ, không thể đổi khách hàng.',
    }
  }
  if (isAdminUser(user) || !(financialChanged || customerChanged)) return null
  if (events.some((ev) => ['SALE', 'RENEWAL'].includes(ev.eventType) && isPastMonth(ev.occurredAt, now))) {
    return { status: 403, message: 'Số liệu tháng trước đã khóa, chỉ quản trị viên được sửa.' }
  }
  const lockedIds = new Set(invoices.filter(isLocked).map((inv) => String(inv._id)))
  const removesPaid = events.some(
    (ev) =>
      lockedIds.has(String(ev.invoiceId)) &&
      (ev.lines || []).some((line) => removedItemIds.has(String(line.serviceItemId)))
  )
  if (removesPaid) {
    return { status: 403, message: 'Gói đã được khách thanh toán, chỉ quản trị viên được xóa.' }
  }
  return null
}
