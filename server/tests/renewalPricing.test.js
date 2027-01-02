import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { applyRenewal, attachRenewalPricing, resolveRenewalPricing } from '../services/projectService.js'

const id = () => new mongoose.Types.ObjectId()

const makeItem = (overrides = {}) => ({
  _id: id(),
  serviceId: id(),
  vendorId: id(),
  packageId: id(),
  packageName: 'Hosting 5GB',
  duration: 1,
  durationUnit: 'YEAR',
  costPrice: 300000,
  sellingPrice: 500000,
  vatRate: 8,
  startDate: new Date('2026-01-01T00:00:00.000Z'),
  endDate: new Date('2027-01-01T00:00:00.000Z'),
  status: 'ACTIVE',
  reminders: [],
  renewals: [],
  ...overrides,
})

const fakeServiceModel = (packages) => ({
  findById: () => ({ select: () => ({ lean: async () => ({ packages }) }) }),
})

test('renewal uses the current catalog price, not the price the item was bought at', async () => {
  const item = makeItem()
  const ServiceModel = fakeServiceModel([
    {
      _id: item.packageId,
      vendorId: item.vendorId,
      packageName: item.packageName,
      costPrice: 350000,
      sellingPrice: 600000,
      vatRate: 10,
      unitPeriod: 'YEAR',
    },
  ])

  const pricing = await resolveRenewalPricing(item, { ServiceModel })
  assert.equal(pricing.sellingPrice, 600000)
  assert.equal(pricing.costPrice, 350000)
  assert.equal(pricing.vatRate, 10)
  assert.equal(pricing.source, 'CATALOG')
})

test('applyRenewal stores the new price on the renewal and leaves the item price untouched', async () => {
  const item = makeItem()
  const project = { customerId: id(), history: [] }
  const pricing = { costPrice: 350000, sellingPrice: 600000, vatRate: 10 }
  const { renewal } = applyRenewal(project, item, 1, new Date('2026-06-01T00:00:00.000Z'), '', 'tester', pricing)

  assert.equal(renewal.sellingPrice, 600000)
  assert.equal(renewal.vatRate, 10)
  assert.equal(item.sellingPrice, 500000, 'giá gốc của gói trong dự án phải giữ nguyên')
  assert.equal(item.costPrice, 300000)
  assert.equal(item.vatRate, 8)
})

test('falls back to the item price when the package is gone or its billing period differs', async () => {
  const item = makeItem()

  const missing = await resolveRenewalPricing(item, { ServiceModel: fakeServiceModel([]) })
  assert.equal(missing.sellingPrice, 500000)
  assert.equal(missing.source, 'PROJECT_ITEM')

  const otherPeriod = await resolveRenewalPricing(item, {
    ServiceModel: fakeServiceModel([
      { _id: item.packageId, vendorId: item.vendorId, packageName: item.packageName, costPrice: 1, sellingPrice: 60000, vatRate: 8, unitPeriod: 'MONTH' },
    ]),
  })
  assert.equal(otherPeriod.sellingPrice, 500000)
  assert.equal(otherPeriod.source, 'PROJECT_ITEM')
})

test('legacy items without packageId are matched by name and vendor', async () => {
  const item = makeItem({ packageId: null })
  const pricing = await resolveRenewalPricing(item, {
    ServiceModel: fakeServiceModel([
      { _id: id(), vendorId: item.vendorId, packageName: item.packageName, costPrice: 350000, sellingPrice: 600000, vatRate: 8, unitPeriod: 'YEAR' },
    ]),
  })
  assert.equal(pricing.sellingPrice, 600000)
})

test('attachRenewalPricing adds the current catalog price to every item without touching the stored price', async () => {
  const serviceId = id()
  const vendorId = id()
  const packageId = id()
  const ServiceModel = {
    find: () => ({
      select: () => ({
        lean: async () => [
          {
            _id: serviceId,
            packages: [
              { _id: packageId, vendorId, packageName: 'Hosting 5GB', costPrice: 350000, sellingPrice: 600000, vatRate: 8, unitPeriod: 'YEAR' },
            ],
          },
        ],
      }),
    }),
  }
  // serviceId / vendorId đã populate như khi trả dự án cho client
  const item = makeItem({ serviceId: { _id: serviceId, name: 'Hosting' }, vendorId: { _id: vendorId }, packageId })
  const orphan = makeItem({ serviceId: id(), packageId: id() })
  const projects = [{ serviceItems: [item, orphan] }]

  await attachRenewalPricing(projects, { ServiceModel })

  assert.equal(projects[0].serviceItems[0].renewalPricing.sellingPrice, 600000)
  assert.equal(projects[0].serviceItems[0].sellingPrice, 500000)
  assert.equal(projects[0].serviceItems[1].renewalPricing.sellingPrice, 500000)
  assert.equal(projects[0].serviceItems[1].renewalPricing.source, 'PROJECT_ITEM')
})

test('keeps the item price when the catalog moved the package to another vendor', async () => {
  const item = makeItem()
  const ServiceModel = fakeServiceModel([
    {
      _id: item.packageId,
      vendorId: id(), // danh mục đã đổi nhà cung cấp của gói này
      packageName: item.packageName,
      costPrice: 100,
      sellingPrice: 600000,
      vatRate: 8,
      unitPeriod: 'YEAR',
    },
  ])

  const pricing = await resolveRenewalPricing(item, { ServiceModel })
  assert.equal(pricing.source, 'PROJECT_ITEM')
  assert.equal(pricing.costPrice, 300000)
  assert.equal(pricing.sellingPrice, 500000)
})
