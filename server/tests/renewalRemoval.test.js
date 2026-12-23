import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import {
  buildBatchRenewalInvoiceData,
  buildInvoiceAdjustment,
  isRenewalInvoiceLine,
  sumInvoiceLines,
} from '../utils/invoice.js'

const id = () => new mongoose.Types.ObjectId()
const issuedAt = new Date('2026-06-01T00:00:00.000Z')
const project = { _id: id(), customerId: id(), leadId: null, projectName: 'Demo' }
const customer = { fullName: 'Khách A', phone: '', email: '', address: '' }

const entry = (packageName, sellingPrice, duration = 1) => ({
  item: {
    _id: id(),
    packageName,
    durationUnit: 'YEAR',
  },
  renewal: {
    _id: id(),
    duration,
    durationUnit: 'YEAR',
    costPrice: Math.round(sellingPrice / 2),
    sellingPrice,
    vatRate: 8,
    previousEndDate: new Date('2026-07-01T00:00:00.000Z'),
    newEndDate: new Date(`${2027 + duration - 1}-07-01T00:00:00.000Z`),
  },
})

test('finds the invoice line that belongs to a renewal and ignores other lines', () => {
  const hosting = entry('Hosting 5GB', 600000)
  const domain = entry('Tên miền .com', 300000)
  const invoice = buildBatchRenewalInvoiceData(project, customer, [hosting, domain], issuedAt)

  const index = invoice.items.findIndex((line) =>
    isRenewalInvoiceLine(line, hosting.item, hosting.renewal)
  )
  assert.equal(index, 0)
  assert.equal(
    invoice.items.findIndex((line) => isRenewalInvoiceLine(line, domain.item, domain.renewal)),
    1
  )
})

test('does not confuse renewals of the same package at different prices', () => {
  const oldPrice = entry('Hosting 5GB', 500000)
  const newPrice = entry('Hosting 5GB', 600000)
  const invoice = buildBatchRenewalInvoiceData(project, customer, [newPrice], issuedAt)

  assert.equal(isRenewalInvoiceLine(invoice.items[0], newPrice.item, newPrice.renewal), true)
  assert.equal(isRenewalInvoiceLine(invoice.items[0], oldPrice.item, oldPrice.renewal), false)
})

test('totals after removing one line equal an invoice built from the remaining renewals only', () => {
  const hosting = entry('Hosting 5GB', 600000)
  const domain = entry('Tên miền .com', 300000, 2)
  const both = buildBatchRenewalInvoiceData(project, customer, [hosting, domain], issuedAt)
  const onlyDomain = buildBatchRenewalInvoiceData(project, customer, [domain], issuedAt)

  const remaining = both.items.filter(
    (line) => !isRenewalInvoiceLine(line, hosting.item, hosting.renewal)
  )
  assert.deepEqual(sumInvoiceLines(remaining), {
    subtotal: onlyDomain.subtotal,
    discountAmount: onlyDomain.discountAmount,
    vatAmount: onlyDomain.vatAmount,
    total: onlyDomain.total,
  })
})

test('paid invoice: removing a renewal line produces a negative adjustment for exactly that line', () => {
  const hosting = entry('Hosting 5GB', 600000)
  const domain = entry('Tên miền .com', 300000)
  const invoice = buildBatchRenewalInvoiceData(project, customer, [hosting, domain], issuedAt)
  const remaining = invoice.items.filter(
    (line) => !isRenewalInvoiceLine(line, hosting.item, hosting.renewal)
  )

  const adjustment = buildInvoiceAdjustment(invoice, { items: remaining, ...sumInvoiceLines(remaining) })

  assert.equal(adjustment.delta.subtotal, -600000)
  assert.equal(adjustment.delta.total, -648000) // 600.000 + VAT 8%
  assert.equal(adjustment.afterItems.length, 1)
  assert.equal(adjustment.afterItems[0].description, 'Tên miền .com')
})

test('removing the only line leaves an empty invoice with zero totals', () => {
  const hosting = entry('Hosting 5GB', 600000)
  const invoice = buildBatchRenewalInvoiceData(project, customer, [hosting], issuedAt)
  const remaining = invoice.items.filter(
    (line) => !isRenewalInvoiceLine(line, hosting.item, hosting.renewal)
  )

  assert.equal(remaining.length, 0)
  assert.deepEqual(sumInvoiceLines(remaining), {
    subtotal: 0,
    discountAmount: 0,
    vatAmount: 0,
    total: 0,
  })
})
