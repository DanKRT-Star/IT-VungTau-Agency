import type { ProjectServiceItem } from '../types/project'

export const getRenewalPreview = (item: ProjectServiceItem, duration: number) => {
  const amount = Math.max(1, duration || 1)
  const vatRate = item.vatRate || 0
  const selling = item.sellingPrice * amount
  const vat = (selling * vatRate) / 100
  const total = selling + vat
  const profit = (item.sellingPrice - item.costPrice) * amount * (1 + vatRate / 100)

  const now = new Date()
  const currentEnd = item.endDate ? new Date(item.endDate) : now
  const base = currentEnd > now ? currentEnd : now
  const newEnd = new Date(base)
  if (item.durationUnit === 'YEAR') newEnd.setFullYear(newEnd.getFullYear() + amount)
  else newEnd.setMonth(newEnd.getMonth() + amount)

  return { amount, selling, vat, total, profit, currentEnd, newEnd }
}
