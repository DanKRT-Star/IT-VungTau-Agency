import test from 'node:test'
import assert from 'node:assert/strict'
import {
  allocateInvoiceDiscount,
  computeFinancials,
  computeFinancialsFromEvents,
  createFinancialAdjustmentEvent,
  createInitialSaleEvent,
  createLegacyFinancialEvents,
  createRenewalEvent,
  createServiceSaleEvent,
} from '../utils/financials.js'
import {
  buildBatchRenewalInvoiceData,
  buildRenewalInvoiceData,
  buildSaleInvoiceData,
  makeInvoiceNumber,
} from '../utils/invoice.js'
import Project from '../models/Project.js'

const assertCloseTo = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} should be close to ${expected}`)

test('allocates invoice discount proportionally and separates the VAT portion', () => {
  const allocation = allocateInvoiceDiscount(
    [
      { kind: 'WEB', revenue: 1000, cost: 300, vatRate: 0 },
      { kind: 'SERVICE', revenue: 1000, cost: 400, vatRate: 10 },
    ],
    210
  )

  assert.equal(allocation.discountGross, 210)
  assert.equal(allocation.discountExVat, 200)
  assertCloseTo(allocation.discountVat, 10)
  assertCloseTo(allocation.lines[0].discountGross, 100)
  assertCloseTo(allocation.lines[0].discountExVat, 100)
  assertCloseTo(allocation.lines[1].discountGross, 110)
  assertCloseTo(allocation.lines[1].discountExVat, 100)
})

test('caps discount at the invoice total', () => {
  const allocation = allocateInvoiceDiscount(
    [{ revenue: 100, cost: 0, vatRate: 10 }],
    500
  )

  assertCloseTo(allocation.discountGross, 110)
  assertCloseTo(allocation.discountExVat, 100)
  assertCloseTo(allocation.discountVat, 10)
})

test('builds a sale invoice snapshot with allocated VAT-inclusive discount', () => {
  const project = {
    _id: 'project-1',
    customerId: 'customer-1',
    projectName: 'Website',
    websiteDevFee: 1000,
    websiteDevCost: 300,
    discount: 210,
    serviceItems: [
      {
        packageName: 'Hosting',
        duration: 1,
        durationUnit: 'YEAR',
        sellingPrice: 1000,
        costPrice: 400,
        vatRate: 10,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2027-01-01T00:00:00.000Z'),
      },
    ],
  }
  const customer = {
    fullName: 'Nguyen Van A',
    phone: '0900000000',
    email: 'a@example.com',
    address: 'Vung Tau',
  }
  const invoice = buildSaleInvoiceData(project, customer, new Date('2026-01-01T00:00:00.000Z'))

  assert.equal(invoice.sourceType, 'SALE')
  assert.equal(invoice.customerName, 'Nguyen Van A')
  assert.equal(invoice.items[1].quantity, 1)
  assert.equal(invoice.items[1].unit, 'năm')
  assert.equal(invoice.discountAmount, 210)
  assert.equal(invoice.vatAmount, 90)
  assert.equal(invoice.total, 1890)
  assert.equal(invoice.paymentStatus, 'UNPAID')
})

test('builds a renewal invoice from the renewal-time price and period', () => {
  const project = {
    _id: 'project-2',
    customerId: 'customer-2',
    projectName: 'Renewal project',
  }
  const customer = { fullName: 'Nguyen Van B' }
  const item = { packageName: 'Email' }
  const renewal = {
    duration: 2,
    durationUnit: 'MONTH',
    sellingPrice: 500,
    costPrice: 250,
    vatRate: 8,
    previousEndDate: new Date('2026-06-01T00:00:00.000Z'),
    newEndDate: new Date('2026-08-01T00:00:00.000Z'),
  }
  const invoice = buildRenewalInvoiceData(
    project,
    customer,
    item,
    renewal,
    new Date('2026-05-01T00:00:00.000Z')
  )

  assert.equal(invoice.sourceType, 'RENEWAL')
  assert.equal(invoice.items[0].quantity, 2)
  assert.equal(invoice.items[0].unit, 'tháng')
  assert.equal(invoice.items[0].unitPrice, 500)
  assert.equal(invoice.items[0].vatAmount, 80)
  assert.equal(invoice.total, 1080)
  assert.equal(invoice.items[0].periodStart, renewal.previousEndDate)
  assert.equal(invoice.items[0].periodEnd, renewal.newEndDate)

  const renewedAfterExpiry = buildRenewalInvoiceData(
    project,
    customer,
    item,
    renewal,
    new Date('2026-07-01T00:00:00.000Z')
  )
  assert.equal(renewedAfterExpiry.items[0].periodStart.toISOString(), '2026-07-01T00:00:00.000Z')
})

test('combines multiple package renewals into one invoice with a line for each package', () => {
  const project = {
    _id: 'project-batch',
    customerId: 'customer-batch',
    projectName: 'Batch renewal',
  }
  const customer = { fullName: 'Nguyen Van C' }
  const issuedAt = new Date('2026-05-01T00:00:00.000Z')
  const invoice = buildBatchRenewalInvoiceData(
    project,
    customer,
    [
      {
        item: { packageName: 'Hosting' },
        renewal: {
          duration: 1,
          durationUnit: 'YEAR',
          sellingPrice: 1000,
          costPrice: 500,
          vatRate: 10,
          previousEndDate: new Date('2026-06-01T00:00:00.000Z'),
          newEndDate: new Date('2027-06-01T00:00:00.000Z'),
        },
      },
      {
        item: { packageName: 'Email' },
        renewal: {
          duration: 2,
          durationUnit: 'MONTH',
          sellingPrice: 250,
          costPrice: 100,
          vatRate: 8,
          previousEndDate: new Date('2026-06-01T00:00:00.000Z'),
          newEndDate: new Date('2026-08-01T00:00:00.000Z'),
        },
      },
    ],
    issuedAt
  )

  assert.equal(invoice.sourceType, 'RENEWAL')
  assert.equal(invoice.items.length, 2)
  assert.deepEqual(invoice.items.map((line) => line.description), ['Hosting', 'Email'])
  assert.equal(invoice.subtotal, 1500)
  assert.equal(invoice.vatAmount, 140)
  assert.equal(invoice.total, 1640)
})

test('generates invoice numbers with issue date and unique document id', () => {
  assert.equal(
    makeInvoiceNumber('abcdef123456', new Date('2026-12-06T00:00:00.000Z')),
    'HD-20261206-ABCDEF123456'
  )
})

test('computes net project profit and payable total after invoice discount', () => {
  const financials = computeFinancials(
    1000,
    210,
    [{ sellingPrice: 1000, costPrice: 400, duration: 1, vatRate: 10 }],
    300
  )

  assert.deepEqual(
    {
      vatAmount: financials.vatAmount,
      discountExVat: financials.discountExVat,
      discountVat: financials.discountVat,
      grandTotal: financials.grandTotal,
      estimatedProfit: financials.estimatedProfit,
    },
    {
      vatAmount: 90,
      discountExVat: 200,
      discountVat: 10,
      grandTotal: 1890,
      estimatedProfit: 1100,
    }
  )
})

test('records financial edits as adjustments without reversing removed service sales', () => {
  const before = {
    customerId: 'customer-1',
    websiteDevFee: 1000,
    websiteDevCost: 200,
    discount: 100,
    serviceItems: [
      {
        _id: 'item-1',
        serviceId: 'service-1',
        vendorId: 'vendor-1',
        packageId: 'package-1',
        packageName: 'Annual plan',
        duration: 1,
        sellingPrice: 1000,
        costPrice: 500,
        vatRate: 0,
      },
    ],
  }
  const updated = {
    ...before,
    websiteDevFee: 1200,
    websiteDevCost: 300,
    discount: 200,
  }

  const adjustment = createFinancialAdjustmentEvent(before, updated)

  assert.equal(adjustment.eventType, 'ADJUSTMENT')
  assert.equal(adjustment.lines.reduce((sum, line) => sum + line.grossRevenue, 0), 200)
  assert.ok(Math.abs(adjustment.lines.reduce((sum, line) => sum + line.revenue, 0) - 100) < 1e-9)
  assert.equal(adjustment.lines.reduce((sum, line) => sum + line.cost, 0), 100)
  assert.equal(adjustment.lines.reduce((sum, line) => sum + line.discountGross, 0), 100)
  assert.equal(
    createFinancialAdjustmentEvent(before, { ...before, serviceItems: [] }),
    null
  )
})

test('builds legacy sale, renewal, and churn events for existing projects', () => {
  const project = {
    _id: 'project-1',
    customerId: 'customer-1',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    websiteDevFee: 500,
    websiteDevCost: 100,
    discount: 0,
    serviceItems: [
      {
        _id: 'item-1',
        serviceId: 'service-1',
        vendorId: 'vendor-1',
        packageId: 'package-1',
        packageName: 'Annual plan',
        duration: 1,
        sellingPrice: 1200,
        costPrice: 600,
        vatRate: 10,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2026-12-31T00:00:00.000Z'),
        status: 'EXPIRED',
        renewals: [
          {
            _id: 'renewal-1',
            duration: 1,
            sellingPrice: 1300,
            costPrice: 650,
            vatRate: 10,
            renewedAt: new Date('2026-12-01T00:00:00.000Z'),
            previousEndDate: new Date('2026-11-30T00:00:00.000Z'),
          },
        ],
      },
    ],
  }

  const events = createLegacyFinancialEvents(project)

  assert.deepEqual(events.map((event) => event.eventType), ['SALE', 'RENEWAL', 'CHURN'])
  assert.equal(events[0].occurredAt, project.createdAt)
  assert.equal(events[1].lines[0].revenue, 1300)
  assert.equal(events[1].previousEndDate, project.serviceItems[0].renewals[0].previousEndDate)
  assert.equal(events[2].previousEndDate, project.serviceItems[0].endDate)
})

test('preserves sale snapshots when a service item is removed from the project', async () => {
  const project = new Project({
    customerId: '000000000000000000000001',
    projectName: 'Historical sale',
    websiteDevFee: 500,
    websiteDevCost: 100,
    discount: 0,
    serviceItems: [
      {
        serviceId: '000000000000000000000002',
        vendorId: '000000000000000000000003',
        packageId: '000000000000000000000004',
        packageName: 'Annual plan',
        duration: 1,
        durationUnit: 'YEAR',
        sellingPrice: 1200,
        costPrice: 600,
        vatRate: 10,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2027-01-01T00:00:00.000Z'),
      },
    ],
  })
  project.financialEvents.push(createLegacyFinancialEvents(project)[0])

  await project.validate()
  const originalRevenue = project.financialEvents[0].lines[1].revenue
  project.set({ serviceItems: [] })

  assert.equal(project.financialEvents[0].lines[1].revenue, originalRevenue)
  await project.validate()
})

test('allocates discount only to initial items and web fee, excluding added-later items', () => {
  const initialItem = {
    _id: 'item-init',
    packageName: 'Hosting',
    sellingPrice: 1000,
    costPrice: 400,
    duration: 1,
    vatRate: 0,
    isInitial: true,
  }
  const addedItem = {
    _id: 'item-added',
    packageName: 'Email',
    sellingPrice: 1000,
    costPrice: 300,
    duration: 1,
    vatRate: 10,
    isInitial: false,
  }

  // Discount = 200 applies only to web (1000, VAT 0%) + initialItem (1000, VAT 0%), NOT addedItem (VAT 10%)
  const fin = computeFinancials(1000, 200, [initialItem, addedItem], 200)
  assert.equal(fin.discountExVat, 200)
  assert.equal(fin.discountVat, 0)
  assert.equal(fin.vatAmount, 100) // full 10% VAT on addedItem untouched
  assert.equal(fin.grandTotal, 2900) // 1000 + 1000 - 200 + 1000 + 100
  assert.equal(fin.estimatedProfit, 1900) // (2800 - 200 - 400 - 300)
})

test('computeFinancialsFromEvents matches computeFinancials across initial sale, added sale, and renewal', () => {
  const initialItem = {
    _id: 'item-init',
    serviceId: 's1',
    vendorId: 'v1',
    packageId: 'p1',
    packageName: 'Hosting',
    duration: 1,
    sellingPrice: 1000,
    costPrice: 400,
    vatRate: 10,
    isInitial: true,
    renewals: [
      {
        _id: 'ren-1',
        duration: 1,
        sellingPrice: 1200,
        costPrice: 500,
        vatRate: 10,
        renewedAt: new Date('2027-01-01T00:00:00.000Z'),
        previousEndDate: new Date('2027-01-01T00:00:00.000Z'),
      },
    ],
  }
  const addedItem = {
    _id: 'item-added',
    serviceId: 's2',
    vendorId: 'v2',
    packageId: 'p2',
    packageName: 'SSL',
    duration: 1,
    sellingPrice: 500,
    costPrice: 200,
    vatRate: 8,
    isInitial: false,
  }
  const project = {
    _id: 'proj-1',
    customerId: 'cust-1',
    websiteDevFee: 1000,
    websiteDevCost: 300,
    discount: 210,
    serviceItems: [initialItem, addedItem],
  }

  const events = [
    createInitialSaleEvent({ ...project, serviceItems: [initialItem] }),
    createServiceSaleEvent(addedItem, project.customerId),
    createRenewalEvent(initialItem, initialItem.renewals[0], project.customerId),
  ]

  assert.deepEqual(
    computeFinancialsFromEvents(events),
    computeFinancials(
      project.websiteDevFee,
      project.discount,
      project.serviceItems,
      project.websiteDevCost
    )
  )
})
