import StaffPresence from '#models/StaffPresence.js'

export const STAFF_INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000

export const resolvePresencePeriod = (presence, now = new Date()) => {
  const timeoutAt = new Date(
    new Date(presence.lastActivityAt).getTime() + STAFF_INACTIVITY_TIMEOUT_MS
  )
  const isOnline = !presence.endedAt && now < timeoutAt

  return {
    endedAt: presence.endedAt || (isOnline ? null : timeoutAt),
    endReason: presence.endReason || (isOnline ? null : 'timeout'),
    isOnline,
  }
}

export const closeOpenPresence = async (authSessionId, now, reason = 'logout') => {
  const presence = await StaffPresence.findOne({
    authSessionId,
    endedAt: null,
  }).sort({ startedAt: -1 })
  if (!presence) return

  const timeoutAt = new Date(
    presence.lastActivityAt.getTime() + STAFF_INACTIVITY_TIMEOUT_MS
  )
  const timedOut = now >= timeoutAt
  presence.endedAt = timedOut ? timeoutAt : now
  presence.endReason = timedOut ? 'timeout' : reason
  await presence.save()
}
