import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import Invoice from '../models/Invoice.js'
import { buildInvoiceAdjustment, makeAdjustmentNumber } from '#domain/invoice.js'

const baseItem = {
  description: 'Phí làm web',
  quantity: 1,
  unit: 'dịch vụ',
  unitPrice: 1000000,
  vatRate: 0,
  subtotal: 1000000,
  discountAmount: 0,
  vatAmount: 0,
  total: 1000000,
}

const makeInvoice = (overrides = {}) =>
  Invoice.hydrate({
    _id: new mongoose.Types.ObjectId(),
    invoiceNumber: 'HD-20260101-TEST1',
    projectId: new mongoose.Types.ObjectId(),
    customerId: new mongoose.Types.ObjectId(),
    sourceType: 'SALE',
    issuedAt: new Date('2026-01-01T00:00:00.000Z'),
    customerName: 'Khách A',
    projectName: 'Dự án A',
    items: [baseItem],
    subtotal: 1000000,
    discountAmount: 0,
    vatAmount: 0,
    total: 1000000,
    ...overrides,
  })

const runSaveHooks = (invoice) => {
  const hooks = Invoice.schema.s.hooks._pres.get('save') || []
  for (const hook of hooks) hook.fn.call(invoice)
}

test('Hóa đơn đã thanh toán không được sửa dù có allowProjectCorrection', () => {
  const invoice = makeInvoice({ paymentStatus: 'PAID', paidAt: new Date() })
  invoice.customerName = 'Khách B'
  invoice.$locals.allowProjectCorrection = true
  assert.throws(() => runSaveHooks(invoice), /đã thanh toán/)
})

test('Hóa đơn chưa thanh toán vẫn được đính chính khi có allowProjectCorrection', () => {
  const invoice = makeInvoice()
  invoice.customerName = 'Khách B'
  invoice.$locals.allowProjectCorrection = true
  assert.doesNotThrow(() => runSaveHooks(invoice))
})

test('Chặn đổi trạng thái thanh toán PAID -> UNPAID ở tầng model', () => {
  const invoice = makeInvoice({ paymentStatus: 'PAID', paidAt: new Date() })
  invoice.paymentStatus = 'UNPAID'
  invoice.paidAt = null
  assert.throws(() => runSaveHooks(invoice), /không được chuyển sang trạng thái khác/)
})

test('buildInvoiceAdjustment: không đổi thì không lập phiếu', () => {
  const invoice = makeInvoice()
  const rebuilt = { items: [baseItem], subtotal: 1000000, discountAmount: 0, vatAmount: 0, total: 1000000 }
  assert.equal(buildInvoiceAdjustment(invoice, rebuilt), null)
  assert.equal(buildInvoiceAdjustment(invoice, null), null)
})

test('buildInvoiceAdjustment: tính chênh lệch (có thể âm)', () => {
  const invoice = makeInvoice()
  const up = buildInvoiceAdjustment(invoice, {
    items: [{ ...baseItem, unitPrice: 1500000, subtotal: 1500000, total: 1500000 }],
    subtotal: 1500000,
    discountAmount: 0,
    vatAmount: 0,
    total: 1500000,
  })
  assert.equal(up.delta.total, 500000)
  assert.equal(up.before.total, 1000000)
  assert.equal(up.after.total, 1500000)

  const down = buildInvoiceAdjustment(invoice, {
    items: [{ ...baseItem, unitPrice: 800000, subtotal: 800000, total: 800000 }],
    subtotal: 800000,
    discountAmount: 0,
    vatAmount: 0,
    total: 800000,
  })
  assert.equal(down.delta.total, -200000)
  assert.equal(down.delta.subtotal, -200000)
})

test('buildInvoiceAdjustment: mốc so sánh là phiếu gần nhất, không cộng dồn', () => {
  const baseline = {
    subtotal: 1500000,
    discountAmount: 0,
    vatAmount: 0,
    total: 1500000,
    items: [{ ...baseItem, unitPrice: 1500000, subtotal: 1500000, total: 1500000 }],
  }
  const second = buildInvoiceAdjustment(baseline, {
    items: [{ ...baseItem, unitPrice: 1600000, subtotal: 1600000, total: 1600000 }],
    subtotal: 1600000,
    discountAmount: 0,
    vatAmount: 0,
    total: 1600000,
  })
  assert.equal(second.delta.total, 100000)
})

test('makeAdjustmentNumber có tiền tố DC-', () => {
  assert.match(makeAdjustmentNumber('abc123', new Date('2026-03-05T10:00:00Z')), /^DC-20260305-ABC123$/)
})
