import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getFinancialEditBlock } from '#domain/financeRules.js'
import { isPeriodInTarget, previousPeriodKey, targetCountFor } from '#domain/targetPeriod.js'

const now = new Date('2026-12-23T00:00:00Z')
const base = {
  user: { role: 'pm' },
  events: [{ eventType: 'SALE', isInitial: true, occurredAt: new Date('2026-03-10'), invoiceId: 'i1', lines: [] }],
  invoices: [{ _id: 'i1', paymentStatus: 'UNPAID' }],
  adjustedInvoiceIds: new Set(),
  removedItemIds: new Set(),
  addsItems: false,
  customerChanged: false,
  financialChanged: true,
  now,
}

test('khóa sổ: PM không sửa được số tháng trước, admin được', () => {
  assert.equal(getFinancialEditBlock(base)?.status, 403)
  assert.equal(getFinancialEditBlock({ ...base, user: { role: 'admin' } }), null)
  assert.equal(getFinancialEditBlock({ ...base, financialChanged: false }), null)
})

test('không thêm gói ghi lùi, không đổi khách khi hóa đơn đã trả', () => {
  const admin = { ...base, user: { role: 'admin' } }
  assert.equal(getFinancialEditBlock({ ...admin, addsItems: true })?.status, 400)
  const paid = { ...admin, invoices: [{ _id: 'i1', paymentStatus: 'PAID' }], customerChanged: true }
  assert.equal(getFinancialEditBlock(paid)?.status, 400)
})

test('chỉ tiêu theo thời gian hiệu lực và giữ targetCount của kỳ cũ', () => {
  const target = { frequency: 'MONTHLY', startDate: new Date('2026-10-05'), endDate: null, targetCount: 9 }
  assert.equal(isPeriodInTarget(target, '2026-09'), false)
  assert.equal(isPeriodInTarget(target, '2026-10'), true)
  assert.equal(previousPeriodKey('MONTHLY', new Date('2026-03-31T05:00:00Z')), '2026-02')
  assert.equal(targetCountFor(target, '2026-11', [{ targetCount: 4 }], now), 4)
  assert.equal(targetCountFor(target, '2026-12', [{ targetCount: 4 }], now), 9)
})
