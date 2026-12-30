import { toIdString } from '#utils/ids.js'

export const addRecentPackageTransactions = (event, sixMonthsAgo, now, counts) => {
  const occurredAt = new Date(event.occurredAt)
  if (
    !['SALE', 'RENEWAL'].includes(event.eventType) ||
    !(occurredAt >= sixMonthsAgo && occurredAt <= now)
  ) {
    return
  }

  for (const line of event.lines || []) {
    const packageId = toIdString(line.packageId)
    if (line.kind !== 'SERVICE' || !packageId) continue
    counts.set(packageId, (counts.get(packageId) || 0) + 1)
  }
}
