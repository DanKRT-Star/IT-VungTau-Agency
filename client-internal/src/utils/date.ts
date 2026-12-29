export const MS_PER_DAY = 1000 * 60 * 60 * 24

export interface RemainingDaysMeta {
  daysRemaining: number | null
  label: string
  className: string
}

export function getRemainingDaysCeil(
  endDateValue: string | Date | undefined,
  nowMs: number,
  options?: {
    warnDays?: number
    warnClassName?: string
    okClassName?: string
    expiredClassName?: string
    emptyLabel?: string
  }
): RemainingDaysMeta {
  const warnDays = options?.warnDays ?? 30
  const expiredClassName = options?.expiredClassName ?? 'font-semibold text-danger'
  const warnClassName = options?.warnClassName ?? 'font-semibold text-warning'
  const okClassName = options?.okClassName ?? 'font-medium text-success'
  const emptyLabel = options?.emptyLabel ?? 'Không có hạn'

  if (!endDateValue) {
    return { daysRemaining: null, label: emptyLabel, className: 'text-fg-muted' }
  }
  const endMs = endDateValue instanceof Date ? endDateValue.getTime() : new Date(endDateValue).getTime()
  if (Number.isNaN(endMs)) {
    return { daysRemaining: null, label: emptyLabel, className: 'text-fg-muted' }
  }

  const diffDays = Math.ceil((endMs - nowMs) / MS_PER_DAY)
  if (diffDays > 0) {
    return {
      daysRemaining: diffDays,
      label: `Còn ${diffDays} ngày`,
      className: diffDays <= warnDays ? warnClassName : okClassName,
    }
  }
  if (diffDays === 0) {
    return {
      daysRemaining: 0,
      label: 'Hết hạn hôm nay',
      className: expiredClassName,
    }
  }
  return {
    daysRemaining: diffDays,
    label: `Quá hạn ${Math.abs(diffDays)} ngày`,
    className: expiredClassName,
  }
}

export function getCalendarRemainingDaysMeta(
  endDateValue: string | Date | undefined,
  now: Date = new Date(),
  warnDays = 15
): RemainingDaysMeta | null {
  if (!endDateValue) return null

  const end = endDateValue instanceof Date ? endDateValue : new Date(endDateValue)
  if (Number.isNaN(end.getTime())) return null

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const startOfEndDay = new Date(end.getFullYear(), end.getMonth(), end.getDate())
  const diffDays = Math.round((startOfEndDay.getTime() - startOfToday.getTime()) / MS_PER_DAY)

  if (diffDays < 0) {
    return {
      daysRemaining: diffDays,
      label: `Quá hạn ${Math.abs(diffDays)} ngày`,
      className: 'text-danger font-medium',
    }
  }
  if (diffDays === 0) {
    return {
      daysRemaining: 0,
      label: 'Hết hạn hôm nay',
      className: 'text-warning font-medium',
    }
  }
  if (diffDays <= warnDays) {
    return {
      daysRemaining: diffDays,
      label: `Còn ${diffDays} ngày`,
      className: 'text-warning font-medium',
    }
  }
  return {
    daysRemaining: diffDays,
    label: `Còn ${diffDays} ngày`,
    className: 'text-fg-muted',
  }
}
