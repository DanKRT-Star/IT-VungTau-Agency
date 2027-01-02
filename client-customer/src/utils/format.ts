export const formatVND = (val = 0) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val)

export const formatDate = (d?: Date | string | null) => {
  if (!d) return '-'
  const date = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleDateString('vi-VN')
}

export const formatDateTime = (d?: Date | string | null) => {
  if (!d) return '-'
  const date = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('vi-VN')
}

export const toLocalDateTimeInput = (iso?: string) => {
  const date = iso ? new Date(iso) : new Date()
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`
}

export const unitLabel = (unit: 'MONTH' | 'YEAR') => (unit === 'YEAR' ? 'năm' : 'tháng')

const MS_PER_DAY = 1000 * 60 * 60 * 24

export function getRemainingDaysMeta(endDateValue: string | Date | undefined, nowMs: number) {
  if (!endDateValue) {
    return { label: 'Không có hạn', className: 'text-fg-muted' }
  }
  const endMs =
    endDateValue instanceof Date ? endDateValue.getTime() : new Date(endDateValue).getTime()
  if (Number.isNaN(endMs)) {
    return { label: 'Không có hạn', className: 'text-fg-muted' }
  }
  const diffDays = Math.ceil((endMs - nowMs) / MS_PER_DAY)
  if (diffDays > 0) {
    return {
      label: `Còn ${diffDays} ngày`,
      className: diffDays <= 30 ? 'font-semibold text-warning' : 'font-medium text-success',
    }
  }
  if (diffDays === 0) {
    return { label: 'Hết hạn hôm nay', className: 'font-semibold text-danger' }
  }
  return { label: `Quá hạn ${Math.abs(diffDays)} ngày`, className: 'font-semibold text-danger' }
}
