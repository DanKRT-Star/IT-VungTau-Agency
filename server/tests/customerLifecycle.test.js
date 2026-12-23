import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import Invoice from '../models/Invoice.js'
import {
  applyCustomerSnapshotToInvoice,
  getDeleteCustomerBlockReason,
  hasInvoiceCustomerFieldsChanged,
} from '../controllers/customerController.js'

test('getDeleteCustomerBlockReason blocks when customer has projects or UNPAID invoices, allows when only PAID invoices remain', () => {
  assert.match(
    getDeleteCustomerBlockReason({ projectCount: 2, unpaidInvoiceCount: 0 }),
    /2 dự án/
  )
  assert.match(
    getDeleteCustomerBlockReason({ projectCount: 0, unpaidInvoiceCount: 3 }),
    /3 hóa đơn chưa thanh toán/
  )
  assert.equal(getDeleteCustomerBlockReason({ projectCount: 0, unpaidInvoiceCount: 0 }), null)
})

test('getDeleteCustomerBlockReason blocks when an invoice adjustment is still uncollected', () => {
  assert.match(getDeleteCustomerBlockReason({ unpaidAdjustmentCount: 1 }), /1 phiếu điều chỉnh/)
})

test('hasInvoiceCustomerFieldsChanged detects changes only in invoice display fields', () => {
  const prev = {
    fullName: 'Khách A',
    phone: '0900000001',
    email: 'a@example.com',
    address: 'Vũng Tàu',
    cccd: '079000000001',
  }
  assert.equal(hasInvoiceCustomerFieldsChanged(prev, { ...prev, cccd: '079000000002' }), false)
  assert.equal(hasInvoiceCustomerFieldsChanged(prev, { ...prev, fullName: 'Khách A1' }), true)
  assert.equal(hasInvoiceCustomerFieldsChanged(prev, { ...prev, address: '' }), true)
})

test('applyCustomerSnapshotToInvoice updates invoice contact snapshot and enables controlled save', () => {
  const invoice = Invoice.hydrate({
    _id: new mongoose.Types.ObjectId(),
    invoiceNumber: 'HD-20260101-CUST1',
    projectId: new mongoose.Types.ObjectId(),
    customerId: new mongoose.Types.ObjectId(),
    sourceType: 'SALE',
    issuedAt: new Date('2026-01-01T00:00:00.000Z'),
    customerName: 'Tên cũ',
    customerPhone: '0900',
    customerEmail: 'old@example.com',
    customerAddress: 'Địa chỉ cũ',
    projectName: 'Dự án X',
    items: [],
    subtotal: 0,
    discountAmount: 0,
    vatAmount: 0,
    total: 0,
    paymentStatus: 'UNPAID',
  })

  applyCustomerSnapshotToInvoice(invoice, {
    fullName: 'Tên mới',
    phone: '0911',
    email: 'new@example.com',
    address: 'Địa chỉ mới',
  })

  assert.equal(invoice.customerName, 'Tên mới')
  assert.equal(invoice.customerPhone, '0911')
  assert.equal(invoice.customerEmail, 'new@example.com')
  assert.equal(invoice.customerAddress, 'Địa chỉ mới')
  assert.equal(invoice.$locals.allowProjectCorrection, true)

  const preSaveHooks = Invoice.schema.s.hooks._pres.get('save') || []
  assert.doesNotThrow(() => {
    for (const hook of preSaveHooks) hook.fn.call(invoice)
  })
})
