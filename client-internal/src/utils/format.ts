export const formatVND = (val = 0) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val)

export const formatDate = (d?: Date | string | null) => {
  if (!d) return '-'
  const date = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleDateString('vi-VN')
}

export const formatTimestamp = (value: string) => {
  const date = new Date(value)
  return {
    date: date.toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }),
    time: date.toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }),
  }
}
