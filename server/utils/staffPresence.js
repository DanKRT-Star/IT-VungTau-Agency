import StaffPresence from '#models/StaffPresence.js'

export const STAFF_INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000

export const resolvePresencePeriod = (presence, now = new Date()) => {
  const nowDate = new Date(now)
  const timeoutAt = new Date(
    new Date(presence.lastActivityAt).getTime() + STAFF_INACTIVITY_TIMEOUT_MS
  )
  const isOnline = !presence.endedAt && nowDate < timeoutAt

  return {
    endedAt: presence.endedAt || (isOnline ? null : timeoutAt),
    endReason: presence.endReason || (isOnline ? null : 'timeout'),
    isOnline,
  }
}

export const closeOpenPresence = async (authSessionId, now = new Date(), reason = 'logout') => {
  const presence = await StaffPresence.findOne({
    authSessionId,
    endedAt: null,
  }).sort({ startedAt: -1 })
  if (!presence) return

  const nowDate = new Date(now)
  const timeoutAt = new Date(
    new Date(presence.lastActivityAt).getTime() + STAFF_INACTIVITY_TIMEOUT_MS
  )
  const timedOut = nowDate >= timeoutAt
  presence.endedAt = timedOut ? timeoutAt : nowDate
  presence.endReason = timedOut ? 'timeout' : reason
  await presence.save()
}