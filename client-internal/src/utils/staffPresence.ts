import type { StaffPresencePeriod } from '../types/auth'

export const STAFF_ACTIVITY_PAGE_SIZE = 20
export const INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000

export interface PresenceSegment extends StaffPresencePeriod {
  start: Date
  end: Date
  duration: number
}

export const getTodayDateString = () => {
  const date = new Date()
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export const getDayRange = (value: string) => {
  const [year, month, day] = value.split('-').map(Number)
  const from = new Date(year, month - 1, day)
  const to = new Date(year, month - 1, day + 1)
  return { from: from.toISOString(), to: to.toISOString() }
}

export const formatPresenceTime = (value: Date | string) =>
  new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' }).format(
    typeof value === 'string' ? new Date(value) : value
  )

export const formatPresenceDuration = (milliseconds: number) => {
  const totalMinutes = Math.max(0, Math.floor(milliseconds / 60_000))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours === 0) return `${minutes} phút`
  if (minutes === 0) return `${hours} giờ`
  return `${hours} giờ ${minutes} phút`
}

export const getPresenceSegmentEnd = (period: StaffPresencePeriod, now: Date) => {
  if (period.endedAt) return new Date(period.endedAt)
  if (period.isOnline) return now
  return new Date(new Date(period.lastActivityAt).getTime() + INACTIVITY_TIMEOUT_MS)
}