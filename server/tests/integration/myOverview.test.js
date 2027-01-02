import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import Customer from '../../models/Customer.js'
import Project from '../../models/Project.js'
import Invoice from '../../models/Invoice.js'
import Ticket from '../../modules/ticket/Ticket.js'
import CustomerReview from '../../modules/review/CustomerReview.js'
import { useTestDB, loginAs, createCustomer, expectStatus } from '../setup/apiHelpers.js'

const URL = '/api/v1/stats/my-overview'

describe('Personal Overview API (/stats/my-overview)', () => {
  useTestDB()

  let admin, pmA, pmB, dev, sales, custA, custB

  beforeEach(async () => {
    admin = await loginAs('admin')
    pmA = await loginAs('pm')
    pmB = await loginAs('pm')
    dev = await loginAs('dev')
    sales = await loginAs('sales')
    custA = await createCustomer({ supportStaffIds: [pmA.user._id, sales.user._id] })
    custB = await createCustomer({ supportStaffIds: [pmB.user._id] })

    await Project.create({
      customerId: custA._id,
      leadId: pmA.user._id,
      projectName: 'Project A',
      websiteDevFee: 10_000_000,
      status: 'ACTIVE',
    })
    await Project.create({
      customerId: custB._id,
      leadId: pmB.user._id,
      projectName: 'Project B',
      websiteDevFee: 20_000_000,
      status: 'ACTIVE',
    })
    await Invoice.create({
      invoiceNumber: 'HD-MYOV-A',
      projectId: (await Project.findOne({ projectName: 'Project A' }))._id,
      leadId: pmA.user._id,
      customerId: custA._id,
      sourceType: 'SALE',
      issuedAt: new Date(),
      customerName: custA.fullName,
      projectName: 'Project A',
      items: [],
      subtotal: 10_000_000,
      discountAmount: 0,
      vatAmount: 0,
      total: 10_000_000,
      paymentStatus: 'UNPAID',
    })
    await Ticket.create({
      ticketNumber: 'TK-MYOV-1',
      type: 'OTHER',
      title: 'Support A',
      customerId: custA._id,
      status: 'OPEN',
      createdByType: 'customer',
      createdByCustomerId: custA._id,
      createdByName: custA.fullName,
    })
    await CustomerReview.create({
      customerId: custA._id,
      targetType: 'PROJECT',
      targetId: (await Project.findOne({ projectName: 'Project A' }))._id,
      targetName: 'Project A',
      resultRating: 5,
      staffRating: 5,
      primaryStaffId: pmA.user._id,
      primaryStaffName: pmA.user.displayName,
      flaggedLow: false,
    })
  })

  it('gives dev only workspace + own reviews and blocks /stats/overview with 403', async () => {
    expectStatus(await dev.get('/api/v1/stats/overview'), 403)
    const body = expectStatus(await dev.get(URL), 200).data

    assert.equal(body.summary, undefined)
    assert.equal(body.timeline, undefined)
    assert.equal(body.vendors, undefined)
    assert.equal(body.capabilities.canViewStats, false)
    assert.equal(body.capabilities.canViewInvoices, false)
    assert.equal(body.capabilities.canViewProjects, true)
    assert.equal(body.capabilities.canViewCustomers, false)
    assert.equal(body.capabilities.canViewTickets, false)
    assert.equal(body.invoices.available, false)
    assert.equal(body.projects.available, true)
    assert.equal(body.projects.total, 0)
    assert.equal(body.customers.available, false)
    assert.equal(body.tickets.available, false)
    // Dev không được xem đánh giá của pmA
    assert.equal(body.reviews.inPeriod.total, 0)
  })

  it('gives sales scoped customers and tickets without leaking revenue or invoices', async () => {
    expectStatus(await sales.get('/api/v1/stats/overview'), 403)
    const body = expectStatus(await sales.get(URL), 200).data

    assert.equal(body.summary, undefined)
    assert.equal(body.capabilities.canViewCustomers, true)
    assert.equal(body.customers.available, true)
    assert.equal(body.customers.total, 1)
    assert.equal(body.invoices.available, false)
    assert.equal(body.reviews.inPeriod.total, 0)
  })

  it('gives pm strictly own projects, invoices, tickets, and reviews', async () => {
    const bodyA = expectStatus(await pmA.get(URL), 200).data
    assert.equal(bodyA.projects.available, true)
    assert.equal(bodyA.projects.total, 1)
    assert.equal(bodyA.invoices.available, true)
    assert.equal(bodyA.invoices.outstandingNow.amount, 10_000_000)
    assert.equal(bodyA.reviews.inPeriod.total, 1)

    const bodyB = expectStatus(await pmB.get(URL), 200).data
    assert.equal(bodyB.projects.total, 1)
    assert.equal(bodyB.invoices.outstandingNow.amount, 0)
    assert.equal(bodyB.reviews.inPeriod.total, 0)

    const bodyAdmin = expectStatus(await admin.get(URL), 200).data
    assert.equal(bodyAdmin.projects.total, 2)
    assert.equal(bodyAdmin.reviews.inPeriod.total, 1)
    assert.equal(await Customer.countDocuments({}), 2)
  })

  it('blocks /stats/overview with 403 when user has stats.view without invoice.view, while keeping /stats/my-overview working', async () => {
    const statsOnly = await loginAs('pm', { permissions: ['stats.view', 'ticket.view'] })
    expectStatus(await statsOnly.get('/api/v1/stats/overview'), 403)
    const body = expectStatus(await statsOnly.get(URL), 200).data
    assert.equal(body.summary, undefined)
    assert.equal(body.invoices.available, false)
    assert.equal(body.tickets.available, true)
  })

  it('gives finance.view_all accountant company-wide overview and invoices without project.view_all', async () => {
    const accountant = await loginAs('pm', {
      permissions: ['invoice.view', 'invoice.update_payment', 'stats.view', 'finance.view_all'],
    })
    const overview = expectStatus(await accountant.get('/api/v1/stats/overview'), 200).data
    assert.equal(overview.scope, 'ALL')
    assert.equal(overview.invoices.available, true)
    assert.equal(overview.invoices.outstandingNow.amount, 10_000_000)

    const myOverview = expectStatus(await accountant.get(URL), 200).data
    assert.equal(myOverview.invoices.outstandingNow.amount, 10_000_000)
    assert.equal(myOverview.projects.available, false)

    const invoices = expectStatus(await accountant.get('/api/v1/invoices'), 200).data
    assert.equal(invoices.length, 1)
    assert.equal(invoices[0].invoiceNumber, 'HD-MYOV-A')
  })
})
