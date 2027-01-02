export interface MetricDatum {
  label: string
  value: number
  color?: string
}

export const recentMonthlyCounts = (
  dates: Array<string | null | undefined>,
  monthCount = 6
): MetricDatum[] => {
  const now = new Date()
  const buckets = new Map<string, number>()
  const months = Array.from({ length: monthCount }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - monthCount + index + 1, 1)
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
    buckets.set(key, 0)
    return { date, key }
  })

  for (const value of dates) {
    if (!value) continue
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) continue
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
    if (buckets.has(key)) buckets.set(key, (buckets.get(key) || 0) + 1)
  }

  return months.map(({ date, key }) => ({
    label: date.toLocaleDateString('vi-VN', { month: 'short', year: '2-digit' }),
    value: buckets.get(key) || 0,
  }))
}

export const CHART_COLORS_BY_STATUS = {
  success: 'var(--color-success)',
  warning: 'var(--color-warning)',
  danger: 'var(--color-danger)',
  neutral: 'var(--color-fg-muted)',
}
