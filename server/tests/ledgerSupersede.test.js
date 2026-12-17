import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import FinancialEvent from '../models/FinancialEvent.js'
import Invoice from '../models/Invoice.js'
import { buildSupersededEventCopies, filterActiveEvents } from '../utils/ledger.js'
import { buildPmKpi } from '../utils/staffKpi.js'

test('filterActiveEvents excludes any event pointed to by supersedes across multi-hop chains', () => {
  const events = [
    { _id: 'e1', eventType: 'SALE', customerName: 'Khách A' },
    { _id: 'e2', eventType: 'SALE', customerName: 'Khách B', supersedes: 'e1' },
    { _id: 'e3', eventType: 'SALE', customerName: 'Khách C', supersedes: 'e2' },
    { _id: 'r1', eventType: 'RENEWAL', customerName: 'Khách A' },
    { _id: 'r2', eventType: 'RENEWAL', customerName: 'Khách C', supersedes: 'r1' },
  ]

  const active = filterActiveEvents(events)
  assert.deepEqual(
    active.map((ev) => ev._id),
    ['e3', 'r2']
  )
})

test('buildSupersededEventCopies keeps eventType, occurredAt, invoiceId, lines and sets supersedes', () => {
  const originalId = new mongoose.Types.ObjectId()
  const invoiceId = new mongoose.Types.ObjectId()
  const oldCustomerId = new mongoose.Types.ObjectId()
  const newCustomerId = new mongoose.Types.ObjectId()
  const projectId = new mongoose.Types.ObjectId()
  const newLeadId = new mongoose.Types.ObjectId()
  const occurredAt = new Date('2026-01-15T08:00:00.000Z')
  const originalLines = [
    {
      lineId: 'web',
      kind: 'WEB',
      packageName: 'Phí làm web',
      grossRevenue: 5000000,
      revenue: 5000000,
      cost: 1500000,
      vatRate: 0,
    },
  ]

  const copies = buildSupersededEventCopies(
    [
      {
        _id: originalId,
        projectId,
        projectName: 'Dự án cũ',
        customerId: oldCustomerId,
        customerName: 'Khách cũ',
        invoiceId,
        eventType: 'SALE',
        isInitial: true,
        occurredAt,
        lines: originalLines,
      },
    ],
    {
      projectId,
      projectName: 'Dự án mới',
      leadId: newLeadId,
      customerId: newCustomerId,
      customerName: 'Khách mới',
    }
  )

  assert.equal(copies.length, 1)
  const copy = copies[0]
  assert.equal(copy.supersedes, originalId)
  assert.equal(copy.eventType, 'SALE')
  assert.equal(copy.isInitial, true)
  assert.equal(copy.occurredAt, occurredAt)
  assert.equal(copy.invoiceId, invoiceId)
  assert.deepEqual(copy.lines, originalLines)
  assert.equal(copy.projectName, 'Dự án mới')
  assert.equal(copy.leadId, newLeadId)
  assert.equal(copy.customerId, newCustomerId)
  assert.equal(copy.customerName, 'Khách mới')
})

test('buildSupersededEventCopies applies line overrides when financial correction occurs', () => {
  const originalId = new mongoose.Types.ObjectId()
  const updatedLines = [
    {
      lineId: 'web',
      kind: 'WEB',
      packageName: 'Phí làm web',
      grossRevenue: 3000000,
      revenue: 3000000,
      cost: 1000000,
      vatRate: 0,
    },
  ]
  const overrides = new Map([[String(originalId), { lines: updatedLines }]])

  const [copy] = buildSupersededEventCopies(
    [
      {
        _id: originalId,
        eventType: 'SALE',
        isInitial: true,
        occurredAt: new Date('2026-01-15T08:00:00.000Z'),
        lines: [{ lineId: 'web', kind: 'WEB', revenue: 5000000, grossRevenue: 5000000, cost: 1000000 }],
      },
    ],
    {
      projectId: new mongoose.Types.ObjectId(),
      projectName: 'Dự án A',
      leadId: null,
      customerId: new mongoose.Types.ObjectId(),
      customerName: 'Khách A',
    },
    overrides
  )

  assert.deepEqual(copy.lines, updatedLines)
})

test('FinancialEvent schema accepts supersedes ref and validates cleanly', async () => {
  const event = new FinancialEvent({
    projectId: new mongoose.Types.ObjectId(),
    projectName: 'Dự án kiểm thử',
    customerId: new mongoose.Types.ObjectId(),
    customerName: 'Khách kiểm thử',
    eventType: 'SALE',
    isInitial: true,
    occurredAt: new Date('2026-02-01T00:00:00.000Z'),
    supersedes: new mongoose.Types.ObjectId(),
    lines: [],
  })

  await event.validate()
  assert.ok(event.supersedes)
})

test('Invoice immutability blocks arbitrary edits unless allowProjectCorrection is set', () => {
  const invoice = Invoice.hydrate({
    _id: new mongoose.Types.ObjectId(),
    invoiceNumber: 'HD-20260101-TEST1',
    projectId: new mongoose.Types.ObjectId(),
    customerId: new mongoose.Types.ObjectId(),
    sourceType: 'SALE',
    issuedAt: new Date('2026-01-01T00:00:00.000Z'),
    customerName: 'Khách A',
    projectName: 'Dự án A',
    items: [
      {
        description: 'Phí làm web',
        quantity: 1,
        unit: 'dịch vụ',
        unitPrice: 1000000,
        vatRate: 0,
        subtotal: 1000000,
        discountAmount: 0,
        vatAmount: 0,
        total: 1000000,
      },
    ],
    subtotal: 1000000,
    discountAmount: 0,
    vatAmount: 0,
    total: 1000000,
  })
  invoice.customerName = 'Khách B'

  const preSaveHooks = Invoice.schema.s.hooks._pres.get('save') || []
  const runHooks = () => {
    for (const hook of preSaveHooks) hook.fn.call(invoice)
  }

  assert.throws(runHooks, /Hóa đơn bất biến/)

  invoice.$locals.allowProjectCorrection = true
  assert.doesNotThrow(runHooks)
})

test('buildPmKpi uses active ledgerEvents for renewal and churn counts when provided', () => {
  const from = new Date('2026-01-01T00:00:00.000Z')
  const to = new Date('2026-02-01T00:00:00.000Z')
  const kpi = buildPmKpi({
    from,
    to,
    now: to,
    projects: [{ status: 'ACTIVE', createdAt: from, statusHistory: [], financialEvents: [] }],
    openCards: [],
    totalCards: 0,
    doneCardsCount: 0,
    teamCardsDone: 0,
    teamTasksDone: 0,
    ledgerEvents: [
      { eventType: 'RENEWAL', occurredAt: new Date('2026-01-10T00:00:00.000Z') },
      { eventType: 'RENEWAL', occurredAt: new Date('2026-01-15T00:00:00.000Z') },
      { eventType: 'CHURN', occurredAt: new Date('2026-01-20T00:00:00.000Z') },
    ],
  })

  assert.equal(kpi.metrics.renewals, 2)
  assert.equal(kpi.metrics.churn, 1)
})
