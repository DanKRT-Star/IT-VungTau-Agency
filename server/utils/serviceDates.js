// Cộng tháng nhưng không tràn sang tháng sau: 31/01 + 1 tháng = 28/02 (hoặc 29/02), không phải 03/03
export const addMonths = (date, months) => {
  const result = new Date(date)
  const day = result.getDate()
  result.setDate(1)
  result.setMonth(result.getMonth() + months)
  const lastDayOfMonth = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate()
  result.setDate(Math.min(day, lastDayOfMonth))
  return result
}

export const calculateEndDate = (startDate, duration, durationUnit) => {
  const months = Number(duration) * (durationUnit === 'YEAR' ? 12 : 1)
  return addMonths(startDate, months)
}
