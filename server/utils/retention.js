import { toIdString } from '#utils/ids.js'

// Một "kỳ đáo hạn" của một gói được định danh bằng (gói, ngày hết hạn cũ).
// Gói hết hạn sinh CHURN (previousEndDate = ngày hết hạn); nếu sau đó khách gia hạn muộn thì
// RENEWAL có CÙNG previousEndDate. Khi đó kỳ này là "đã gia hạn", không được tính thêm là churn.
const dueKey = (event) => {
  const itemId = toIdString(event.serviceItemId || event.lines?.[0]?.serviceItemId)
  const endMs = new Date(event.previousEndDate || event.occurredAt).getTime()
  return itemId && !Number.isNaN(endMs) ? `${itemId}|${endMs}` : null
}

export const buildRenewedDueKeys = (events = []) => {
  const keys = new Set()
  for (const event of events) {
    if (event.eventType !== 'RENEWAL' || !event.previousEndDate) continue
    const key = dueKey(event)
    if (key) keys.add(key)
  }
  return keys
}

export const isChurnRenewedLater = (event, renewedDueKeys) => {
  if (event.eventType !== 'CHURN') return false
  const key = dueKey(event)
  return !!key && renewedDueKeys.has(key)
}
