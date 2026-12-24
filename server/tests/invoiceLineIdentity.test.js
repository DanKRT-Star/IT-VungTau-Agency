import test from 'node:test'
import assert from 'node:assert/strict'
import { isRenewalInvoiceLine, buildInvoiceAdjustment } from '../utils/invoice.js'

const item = { _id: 'item-a', packageName: 'Hosting' }
const renewal = { _id: 'renew-a', duration: 1, sellingPrice: 100, vatRate: 8 }
const line = { lineId: 'item-a:renewal:renew-a', description: 'Hosting', quantity: 1, unitPrice: 100, vatRate: 8, subtotal: 100, discountAmount: 0, vatAmount: 8, total: 108 }
test('renewal identity distinguishes otherwise identical lines', () => {
  assert.equal(isRenewalInvoiceLine(line, item, renewal), true)
  assert.equal(isRenewalInvoiceLine(line, { ...item, _id: 'item-b' }, renewal), false)
  assert.equal(isRenewalInvoiceLine(line, item, { ...renewal, _id: 'renew-b' }), false)
})
test('legacy invoice lines still support content matching', () => {
  assert.equal(isRenewalInvoiceLine({ ...line, lineId: null }, item, renewal), true)
})
test('adjustment snapshot retains line identity and dates', () => {
  const rebuilt = { items: [line], subtotal: 100, discountAmount: 0, vatAmount: 8, total: 108 }
  const adjustment = buildInvoiceAdjustment({ items: [], subtotal: 0, discountAmount: 0, vatAmount: 0, total: 0 }, rebuilt)
  assert.equal(adjustment.afterItems[0].lineId, line.lineId)
})
