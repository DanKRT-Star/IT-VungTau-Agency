import { VN_OFFSET_MS } from '#utils/time.js'

// Khoảng [from, to) của tháng 'YYYY-MM' theo giờ Việt Nam; null nếu sai định dạng
export const getVnMonthRange = (month) => {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(month ?? ''))
  if (!match) return null
  const year = Number(match[1])
  if (year < 1000) return null
  const index = Number(match[2]) - 1
  return {
    from: new Date(Date.UTC(year, index, 1) - VN_OFFSET_MS),
    to: new Date(Date.UTC(year, index + 1, 1) - VN_OFFSET_MS),
  }
}

// 'YYYY-MM' nếu [from, to) đúng là trọn một tháng theo giờ Việt Nam, ngược lại null
export const getVnMonthKey = (from, to) => {
  const month = new Date(from.getTime() + VN_OFFSET_MS).toISOString().slice(0, 7)
  const range = getVnMonthRange(month)
  return range &&
    range.from.getTime() === from.getTime() &&
    range.to.getTime() === to.getTime()
    ? month
    : null
}
