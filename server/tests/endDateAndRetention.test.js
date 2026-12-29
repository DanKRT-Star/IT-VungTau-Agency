import test from 'node:test'
import assert from 'node:assert/strict'
import { calculateEndDate, resolveServiceItemEndDate } from '../utils/serviceDates.js'
import { normalizeHttpUrl } from '../utils/url.js'
import { buildRenewedDueKeys, isChurnRenewedLater } from '../utils/retention.js'

const D = (iso) => new Date(iso)

const renewedItem = () => {
  const startDate = D('2026-01-10T00:00:00.000Z')
  const original = calculateEndDate(startDate, 1, 'YEAR')
  const endDate = calculateEndDate(original, 1, 'YEAR') // đã gia hạn thêm 1 năm
  return {
    startDate,
    endDate,
    duration: 1,
    durationUnit: 'YEAR',
    renewals: [{ duration: 1, durationUnit: 'YEAR' }],
    original,
  }
}

test('resolveServiceItemEndDate: gói mới tính từ ngày bắt đầu + thời lượng', () => {
  const start = D('2026-01-10T00:00:00.000Z')
  const end = resolveServiceItemEndDate({ existing: null, start, duration: 2, durationUnit: 'YEAR' })
  assert.equal(end.getTime(), calculateEndDate(start, 2, 'YEAR').getTime())
})

test('resolveServiceItemEndDate: không đổi kỳ gốc thì giữ endDate đã gồm gia hạn (kể cả khi client không gửi)', () => {
  const existing = renewedItem()
  const end = resolveServiceItemEndDate({
    existing,
    start: existing.startDate,
    duration: 1,
    durationUnit: 'YEAR',
  })
  assert.equal(end.getTime(), existing.endDate.getTime())
})

test('resolveServiceItemEndDate: dịch endDate theo mức đổi của ngày bắt đầu, giữ phần gia hạn', () => {
  const existing = renewedItem()
  const newStart = D('2026-02-10T00:00:00.000Z')
  const end = resolveServiceItemEndDate({
    existing,
    start: newStart,
    duration: 1,
    durationUnit: 'YEAR',
  })
  const expected = calculateEndDate(calculateEndDate(newStart, 1, 'YEAR'), 1, 'YEAR')
  assert.equal(end.toISOString().slice(0, 10), expected.toISOString().slice(0, 10))
  assert.ok(end > existing.endDate)
})

test('resolveServiceItemEndDate: gói cũ chưa gia hạn mà đổi ngày thì tính lại từ đầu', () => {
  const existing = { ...renewedItem(), renewals: [], endDate: calculateEndDate(D('2026-01-10T00:00:00.000Z'), 1, 'YEAR') }
  const newStart = D('2026-03-01T00:00:00.000Z')
  const end = resolveServiceItemEndDate({ existing, start: newStart, duration: 1, durationUnit: 'YEAR' })
  assert.equal(end.getTime(), calculateEndDate(newStart, 1, 'YEAR').getTime())
})

test('normalizeHttpUrl chỉ nhận http(s)', () => {
  assert.deepEqual(normalizeHttpUrl(''), { value: '' })
  assert.deepEqual(normalizeHttpUrl(undefined), { value: '' })
  assert.equal(normalizeHttpUrl('https://example.com/a?b=1').value, 'https://example.com/a?b=1')
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'abc', 'ftp://x.com']) {
    assert.ok(normalizeHttpUrl(bad).error, bad)
  }
  assert.ok(normalizeHttpUrl({}).error)
  assert.ok(normalizeHttpUrl('https://x.com/' + 'a'.repeat(1001)).error)
})

test('retention: CHURN của kỳ đã được gia hạn lại không bị tính nữa', () => {
  const endDate = D('2026-05-01T00:00:00.000Z')
  const churn = { eventType: 'CHURN', serviceItemId: 'item1', previousEndDate: endDate, occurredAt: endDate }
  const lateRenewal = {
    eventType: 'RENEWAL',
    serviceItemId: 'item1',
    previousEndDate: endDate,
    occurredAt: D('2026-05-20T00:00:00.000Z'),
  }
  const otherChurn = { eventType: 'CHURN', serviceItemId: 'item2', previousEndDate: endDate, occurredAt: endDate }
  const nextCycleChurn = {
    eventType: 'CHURN',
    serviceItemId: 'item1',
    previousEndDate: D('2027-05-01T00:00:00.000Z'),
    occurredAt: D('2027-05-01T00:00:00.000Z'),
  }
  const keys = buildRenewedDueKeys([churn, lateRenewal, otherChurn, nextCycleChurn])
  assert.equal(isChurnRenewedLater(churn, keys), true)
  assert.equal(isChurnRenewedLater(otherChurn, keys), false)
  assert.equal(isChurnRenewedLater(nextCycleChurn, keys), false)
  assert.equal(isChurnRenewedLater(lateRenewal, keys), false)
})

test('calculateEndDate tính cuối tháng theo lịch Việt Nam (UTC+7)', () => {
  // 2026-01-30T17:00:00Z = 2026-01-31 00:00 giờ VN -> +1 tháng = 2026-02-28 00:00 giờ VN
  const end = calculateEndDate(D('2026-01-30T17:00:00.000Z'), 1, 'MONTH')
  assert.equal(end.toISOString(), '2026-02-27T17:00:00.000Z')
})
