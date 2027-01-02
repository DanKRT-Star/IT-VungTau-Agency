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

// Kết quả của một sự kiện trong kỳ [inRange]: 'renewed' (gia hạn một kỳ đáo hạn nằm trong kỳ báo cáo),
// 'churned' (rời đi ở kỳ đáo hạn nằm trong kỳ báo cáo, trừ kỳ sau đó đã được gia hạn muộn) hoặc null.
// Trang thống kê và KPI PM cùng dùng hàm này để hai nơi luôn ra cùng một con số.
export const retentionOutcome = (event, renewedDueKeys, inRange) => {
  if (event.eventType === 'CHURN') {
    if (isChurnRenewedLater(event, renewedDueKeys)) return null
    return inRange(event.previousEndDate || event.occurredAt) ? 'churned' : null
  }
  if (event.eventType === 'RENEWAL') {
    return inRange(event.previousEndDate) ? 'renewed' : null
  }
  return null
}
