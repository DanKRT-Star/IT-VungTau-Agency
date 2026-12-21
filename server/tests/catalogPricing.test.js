import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { resolveCatalogItems } from '../services/projectService.js'
import { buildSupersededEventCopies } from '../utils/ledger.js'

const id = () => new mongoose.Types.ObjectId()

const serviceId = id()
const vendorId = id()
const packageId = id()
const catalogService = {
  _id: serviceId,
  packages: [
    { _id: packageId, vendorId, packageName: 'Hosting 5GB', costPrice: 350000, sellingPrice: 600000, vatRate: 10, unitPeriod: 'YEAR' },
  ],
}
const ServiceModel = {
  find: () => ({ select: () => ({ lean: async () => [catalogService] }) }),
}

test('a new item takes price, vendor, service and billing period from the catalog, not from the client', async () => {
  const { items, error } = await resolveCatalogItems(
    [
      {
        serviceId: id(),
        vendorId: id(),
        packageId: String(packageId),
        packageName: 'Hosting 5GB',
        duration: 2,
        durationUnit: 'MONTH',
        costPrice: 1,
        sellingPrice: 1,
        vatRate: 0,
        startDate: '2026-01-01',
      },
    ],
    { ServiceModel }
  )
  assert.equal(error, undefined)
  assert.equal(items[0].sellingPrice, 600000)
  assert.equal(items[0].costPrice, 350000)
  assert.equal(items[0].vatRate, 10)
  assert.equal(items[0].durationUnit, 'YEAR')
  assert.equal(String(items[0].serviceId), String(serviceId))
  assert.equal(String(items[0].vendorId), String(vendorId))
})

test('keeps the custom package name (domain packages use the domain as the name)', async () => {
  const { items } = await resolveCatalogItems(
    [{ packageId: String(packageId), packageName: '  example.vn ', duration: 1 }],
    { ServiceModel }
  )
  assert.equal(items[0].packageName, 'example.vn')
})

test('an existing item with the same package keeps its stored purchase price', async () => {
  const existing = {
    _id: id(),
    serviceId,
    vendorId,
    packageId,
    durationUnit: 'YEAR',
    costPrice: 300000,
    sellingPrice: 500000,
    vatRate: 8,
  }
  const { items } = await resolveCatalogItems(
    [{ _id: String(existing._id), packageId: String(packageId), packageName: 'Hosting 5GB', duration: 3, sellingPrice: 999 }],
    { existingItems: [existing], ServiceModel }
  )
  assert.equal(items[0].sellingPrice, 500000)
  assert.equal(items[0].costPrice, 300000)
  assert.equal(items[0].vatRate, 8)
  assert.equal(items[0].duration, 3)
})

test('switching an existing item to another package uses the catalog price of the new package', async () => {
  const existing = { _id: id(), serviceId, vendorId, packageId: id(), durationUnit: 'YEAR', costPrice: 1, sellingPrice: 2, vatRate: 8 }
  const { items } = await resolveCatalogItems(
    [{ _id: String(existing._id), packageId: String(packageId), packageName: 'Hosting 5GB', duration: 1 }],
    { existingItems: [existing], ServiceModel }
  )
  assert.equal(items[0].sellingPrice, 600000)
})

test('rejects unknown packages, missing packageId and non-integer duration', async () => {
  const empty = { find: () => ({ select: () => ({ lean: async () => [] }) }) }
  assert.match(
    (await resolveCatalogItems([{ packageId: String(id()), packageName: 'X', duration: 1 }], { ServiceModel: empty })).error,
    /không còn trong danh mục/
  )
  assert.match(
    (await resolveCatalogItems([{ packageName: 'X', duration: 1 }], { ServiceModel })).error,
    /chọn gói từ danh mục/
  )
  assert.match(
    (await resolveCatalogItems([{ packageId: String(packageId), duration: 1.5 }], { ServiceModel })).error,
    /số nguyên/
  )
})

test('superseded copies keep the PM at the time of the event, even when the project has a new PM', () => {
  const oldLead = id()
  const newLead = id()
  const [copy] = buildSupersededEventCopies(
    [{ _id: id(), eventType: 'RENEWAL', leadId: oldLead, occurredAt: new Date(), lines: [] }],
    { projectId: id(), projectName: 'P', leadId: newLead, customerId: id(), customerName: 'K' }
  )
  assert.equal(String(copy.leadId), String(oldLead))
})
