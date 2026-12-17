import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { validateServiceAndVendorRefs, withFinancials } from '#services/projectService.js'

const makeModel = (existingIds) => ({
  find: () => ({
    select: () => ({
      lean: async () => existingIds.map((_id) => ({ _id })),
    }),
  }),
})

test('validateServiceAndVendorRefs rejects invalid ObjectId or missing Service / Vendor records', async () => {
  const s1 = new mongoose.Types.ObjectId()
  const v1 = new mongoose.Types.ObjectId()
  const missingId = new mongoose.Types.ObjectId()

  assert.equal(await validateServiceAndVendorRefs([]), null)

  assert.match(
    await validateServiceAndVendorRefs([{ serviceId: 'bad-id', vendorId: v1 }]),
    /không hợp lệ/
  )

  assert.match(
    await validateServiceAndVendorRefs([{ serviceId: missingId, vendorId: v1 }], {
      ServiceModel: makeModel([s1]),
      VendorModel: makeModel([v1]),
    }),
    /Không tìm thấy loại dịch vụ/
  )

  assert.match(
    await validateServiceAndVendorRefs([{ serviceId: s1, vendorId: missingId }], {
      ServiceModel: makeModel([s1]),
      VendorModel: makeModel([v1]),
    }),
    /Không tìm thấy nhà cung cấp/
  )

  assert.equal(
    await validateServiceAndVendorRefs([{ serviceId: s1, vendorId: v1 }], {
      ServiceModel: makeModel([s1]),
      VendorModel: makeModel([v1]),
    }),
    null
  )
})

test('withFinancials computes totals from ledgerEvents and marks added items as non-initial', () => {
  const project = {
    _id: 'p1',
    websiteDevFee: 1000,
    websiteDevCost: 200,
    discount: 100,
    serviceItems: [
      { _id: 'item-1', packageName: 'Hosting', sellingPrice: 1000, costPrice: 400, duration: 1, vatRate: 0 },
      { _id: 'item-2', packageName: 'Email', sellingPrice: 500, costPrice: 200, duration: 1, vatRate: 10 },
    ],
  }
  const ledgerEvents = [
    {
      eventType: 'SALE',
      isInitial: true,
      lines: [
        { kind: 'WEB', revenue: 950, cost: 200, vatRate: 0, discountExVat: 50, discountVat: 0 },
        { kind: 'SERVICE', serviceItemId: 'item-1', revenue: 950, cost: 400, vatRate: 0, discountExVat: 50, discountVat: 0 },
      ],
    },
    {
      eventType: 'SALE',
      isInitial: false,
      serviceItemId: 'item-2',
      lines: [
        { kind: 'SERVICE', serviceItemId: 'item-2', revenue: 500, cost: 200, vatRate: 10, discountExVat: 0, discountVat: 0 },
      ],
    },
  ]

  const result = withFinancials(project, ledgerEvents)
  assert.equal(result.serviceItems[0].isInitial, true)
  assert.equal(result.serviceItems[1].isInitial, false)
  assert.equal(result.financials.grandTotal, 2450)
  assert.equal(result.financials.vatAmount, 50)
  assert.equal(result.financials.estimatedProfit, 1600)
})
