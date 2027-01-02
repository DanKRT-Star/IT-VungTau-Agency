import type { ProjectServiceItem } from '../types/project'

const VN_OFFSET_MS = 7 * 60 * 60 * 1000

// Cộng tháng theo lịch Việt Nam (UTC+7), khớp backend server/utils/serviceDates.js:
// 31/01 + 1 tháng = 28/02 (hoặc 29/02 năm nhuận), không tràn sang 03/03
const addMonthsVn = (date: Date, months: number) => {
  const vn = new Date(date.getTime() + VN_OFFSET_MS)
  const day = vn.getUTCDate()
  vn.setUTCDate(1)
  vn.setUTCMonth(vn.getUTCMonth() + months)
  const lastDayOfMonth = new Date(
    Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth() + 1, 0)
  ).getUTCDate()
  vn.setUTCDate(Math.min(day, lastDayOfMonth))
  return new Date(vn.getTime() - VN_OFFSET_MS)
}

// Giá đang áp dụng cho gói: giá hiện hành trong danh mục (khi gia hạn sẽ tính theo giá này),
// nếu server không trả thì dùng giá lúc mua đã lưu trên gói
export const getCurrentPricing = (item: ProjectServiceItem) => item.renewalPricing ?? item

export const getRenewalPreview = (item: ProjectServiceItem, duration: number) => {
  const amount = Math.max(1, duration || 1)
  const price = getCurrentPricing(item)
  const vatRate = price.vatRate || 0
  const selling = price.sellingPrice * amount
  const vat = (selling * vatRate) / 100
  const total = selling + vat
  const profit = (price.sellingPrice - price.costPrice) * amount * (1 + vatRate / 100)

  const now = new Date()
  const currentEnd = item.endDate ? new Date(item.endDate) : now
  const base = currentEnd > now ? currentEnd : now
  const months = amount * (item.durationUnit === 'YEAR' ? 12 : 1)
  const newEnd = addMonthsVn(base, months)

  return { amount, sellingPrice: price.sellingPrice, vatRate, selling, vat, total, profit, currentEnd, newEnd }
}