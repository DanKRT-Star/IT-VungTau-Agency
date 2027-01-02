import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import Customer from '../../models/Customer.js'
import Invoice from '../../models/Invoice.js'
import Project from '../../models/Project.js'
import Service from '../../models/Service.js'
import Vendor from '../../models/Vendor.js'
import Workspace from '../../models/Workspace.js'
import Ticket from '../../modules/ticket/Ticket.js'
import { makeTicketNumber } from '../../modules/ticket/Ticket.js'
import mongoose from 'mongoose'
import {
  useTestDB,
  api,
  loginAs,
  createCustomer,
  expectStatus,
} from '../setup/apiHelpers.js'

const PORTAL_PASSWORD = 'PortalPassword123!'

const portalLoginAs = async (admin, customer, username) => {
  expectStatus(
    await admin.post(`/api/v1/customers/${customer._id}/portal-account`, {
      username,
      password: PORTAL_PASSWORD,
    }),
    201
  )
  await Customer.updateOne({ _id: customer._id }, { $set: { mustChangePassword: false } })
  const res = await api().post('/api/v1/portal/auth/signin').send({
    username,
    password: PORTAL_PASSWORD,
  })
  const body = expectStatus(res, 200)
  return {
    get: (url) => api().get(url).set('Authorization', `Bearer ${body.accessToken}`),
  }
}

describe('Global Search API (Internal & Portal)', () => {
  useTestDB()

  let admin, pm, dev, salesA, salesB, customerA, customerB, portalA

  beforeEach(async () => {
    admin = await loginAs('admin')
    pm = await loginAs('pm')
    dev = await loginAs('dev')
    salesA = await loginAs('sales')
    salesB = await loginAs('sales')

    customerA = await createCustomer({
      fullName: 'Alpha Bakery',
      phone: '0901234567',
      email: 'alpha@example.com',
      cccd: '079099000111',
      supportStaffIds: [pm.user._id, salesA.user._id],
    })
    customerB = await createCustomer({
      fullName: 'Alpha Motors',
      phone: '0907654321',
      email: 'motors@example.com',
      cccd: '079099000222',
      supportStaffIds: [salesB.user._id],
    })

    const projA = await Project.create({
      projectName: 'alpha-bakery.vn',
      customerId: customerA._id,
      leadId: pm.user._id,
      status: 'ACTIVE',
      websiteDevFee: 1_000_000,
    })
    const projB = await Project.create({
      projectName: 'alpha-motors.vn',
      customerId: customerB._id,
      leadId: admin.user._id,
      status: 'ACTIVE',
      websiteDevFee: 2_000_000,
    })

    await Invoice.create({
      invoiceNumber: 'INV-ALPHA-1',
      projectId: projA._id,
      leadId: pm.user._id,
      customerId: customerA._id,
      sourceType: 'SALE',
      customerName: customerA.fullName,
      projectName: projA.projectName,
      items: [
        {
          description: 'Alpha gói web',
          quantity: 1,
          unit: 'gói',
          unitPrice: 1_000_000,
          vatRate: 0,
          subtotal: 1_000_000,
          discountAmount: 0,
          vatAmount: 0,
          total: 1_000_000,
        },
      ],
      subtotal: 1_000_000,
      discountAmount: 0,
      vatAmount: 0,
      total: 1_000_000,
      paymentStatus: 'UNPAID',
    })
    await Invoice.create({
      invoiceNumber: 'INV-ALPHA-2',
      projectId: projB._id,
      leadId: admin.user._id,
      customerId: customerB._id,
      sourceType: 'SALE',
      customerName: customerB.fullName,
      projectName: projB.projectName,
      items: [
        {
          description: 'Alpha gói web B',
          quantity: 1,
          unit: 'gói',
          unitPrice: 2_000_000,
          vatRate: 0,
          subtotal: 2_000_000,
          discountAmount: 0,
          vatAmount: 0,
          total: 2_000_000,
        },
      ],
      subtotal: 2_000_000,
      discountAmount: 0,
      vatAmount: 0,
      total: 2_000_000,
      paymentStatus: 'UNPAID',
    })

    const tkAId = new mongoose.Types.ObjectId()
    await Ticket.create({
      _id: tkAId,
      ticketNumber: makeTicketNumber(tkAId),
      type: 'OTHER',
      customerId: customerA._id,
      projectId: projA._id,
      title: 'Alpha support A',
      createdByType: 'customer',
      createdByCustomerId: customerA._id,
    })
    const tkBId = new mongoose.Types.ObjectId()
    await Ticket.create({
      _id: tkBId,
      ticketNumber: makeTicketNumber(tkBId),
      type: 'OTHER',
      customerId: customerB._id,
      projectId: projB._id,
      title: 'Alpha support B',
      createdByType: 'customer',
      createdByCustomerId: customerB._id,
    })

    await Workspace.create({ name: 'Alpha Workspace', createdBy: admin.user._id })
    const vendor = await Vendor.create({ name: 'Alpha Vendor', taxCode: '0312345678' })
    await Service.create({
      name: 'Hosting Alpha',
      code: 'HOST_ALPHA',
      packages: [
        {
          packageName: 'Alpha SSD 10GB',
          vendorId: vendor._id,
          unitPeriod: 'YEAR',
          costPrice: 100_000,
          sellingPrice: 500_000,
          vatRate: 10,
        },
      ],
    })

    portalA = await portalLoginAs(admin, customerA, 'alphabakery')
  })

  it('returns empty groups for short query and scoped results by permission', async () => {
    const shortRes = expectStatus(await admin.get('/api/v1/search?q=a'), 200).data
    assert.equal(shortRes.customers.length, 0)
    assert.equal(shortRes.projects.length, 0)

    const adminRes = expectStatus(await admin.get('/api/v1/search?q=Alpha'), 200).data
    assert.equal(adminRes.customers.length, 2)
    assert.equal(adminRes.projects.length, 2)
    assert.equal(adminRes.invoices.length, 2)
    assert.equal(adminRes.tickets.length, 2)
    assert.equal(adminRes.workspaces.length, 1)
    assert.equal(adminRes.packages.length, 1)
    assert.equal(adminRes.vendors.length, 1)

    // Sales A chỉ thấy khách A & ticket A (không thấy khách B, hóa đơn, NCC, nhân sự)
    const salesRes = expectStatus(await salesA.get('/api/v1/search?q=Alpha'), 200).data
    assert.equal(salesRes.customers.length, 1)
    assert.equal(salesRes.customers[0].fullName, 'Alpha Bakery')
    assert.equal(salesRes.tickets.length, 1)
    assert.equal(salesRes.tickets[0].title, 'Alpha support A')
    assert.equal(salesRes.invoices.length, 0)
    assert.equal(salesRes.vendors.length, 0)
    assert.equal(salesRes.staff.length, 0)

    // Dev không có quyền xem khách hàng, hóa đơn, ticket, NCC, nhân sự, workspace chưa tham gia
    const devRes = expectStatus(await dev.get('/api/v1/search?q=Alpha'), 200).data
    assert.equal(devRes.customers.length, 0)
    assert.equal(devRes.invoices.length, 0)
    assert.equal(devRes.tickets.length, 0)
    assert.equal(devRes.vendors.length, 0)
    assert.equal(devRes.workspaces.length, 0)
    assert.equal(devRes.staff.length, 0)
  })

  it('isolates portal search results strictly to authenticated customer', async () => {
    const res = expectStatus(await portalA.get('/api/v1/portal/search?q=Alpha'), 200).data
    assert.equal(res.projects.length, 1)
    assert.equal(res.projects[0].projectName, 'alpha-bakery.vn')
    assert.equal(res.invoices.length, 1)
    assert.equal(res.invoices[0].invoiceNumber, 'INV-ALPHA-1')
    assert.equal(res.tickets.length, 1)
    assert.equal(res.tickets[0].title, 'Alpha support A')

    // Staff token không được gọi portal search
    const staffDenied = await admin.get('/api/v1/portal/search?q=Alpha')
    assert.ok([401, 403].includes(staffDenied.status))
  })
})
