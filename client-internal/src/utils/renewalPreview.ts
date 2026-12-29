import type { ProjectServiceItem } from '../types/project'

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
  const newEnd = new Date(base)
  if (item.durationUnit === 'YEAR') newEnd.setFullYear(newEnd.getFullYear() + amount)
  else newEnd.setMonth(newEnd.getMonth() + amount)

  return { amount, sellingPrice: price.sellingPrice, vatRate, selling, vat, total, profit, currentEnd, newEnd }
}