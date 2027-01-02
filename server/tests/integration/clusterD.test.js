import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'

import Customer from '../../models/Customer.js'
import FinancialEvent from '../../models/FinancialEvent.js'
import Invoice from '../../models/Invoice.js'
import InvoiceAdjustment from '../../models/InvoiceAdjustment.js'
import InvoiceSettlement from '../../models/InvoiceSettlement.js'
import Notification from '../../modules/notification/Notification.js'
import Project from '../../models/Project.js'
import Session from '../../models/Session.js'
import Supporter from '../../models/Supporter.js'
import User from '../../models/User.js'
import Vendor from '../../models/Vendor.js'
import Workspace from '../../models/Workspace.js'
import PaymentIntent from '../../modules/payment/PaymentIntent.js'
import { queryActiveEvents } from '../../domain/ledger.js'
import { markNotificationRead } from '../../modules/notification/notificationService.js'
import { activateDraftProject } from '../../services/invoicePaymentService.js'
import {
  useTestDB,
  loginAs,
  createCustomer,
  createService,
  createUser,
  createVendor,
  expectStatus,
  fakeId,
  serviceItemOf,
} from '../setup/apiHelpers.js'

describe('Cluster D — Schema, Indexes, Ledger & LOW Hardening', () => {
  useTestDB()

  it('enforces unique partial indexes on Customer, Vendor, and pending PaymentIntent, plus email regex & immutability hooks', async () => {
    const c1 = await createCustomer({ cccd: '012345678901' })
    await assert.rejects(() => createCustomer({ cccd: '012345678901', email: 'dup@example.com' }))
    assert.ok(c1._id)

    await createVendor({ taxCode: '0123456789' })
    await assert.rejects(() => Vendor.create({ name: 'Dup Vendor', taxCode: '0123456789' }))

    const invId = new mongoose.Types.ObjectId()
    await PaymentIntent.create({
      invoiceId: invId,
      customerId: c1._id,
      paymentCode: 'ITVTDUP001',
      paymentKind: 'INVOICE',
      expectedAmount: 100_000,
      status: 'PENDING',
    })
    await assert.rejects(() =>
      PaymentIntent.create({
        invoiceId: invId,
        customerId: c1._id,
        paymentCode: 'ITVTDUP002',
        paymentKind: 'INVOICE',
        expectedAmount: 100_000,
        status: 'PENDING',
      })
    )

    await assert.rejects(() =>
      User.create({
        username: 'bademail',
        hashedPassword: 'hash',
        email: 'a@b.com,c@d.com',
        displayName: 'Bad',
        role: 'dev',
      })
    )
    await assert.rejects(() =>
      Supporter.create({ role: 'pm', fullName: 'Bad Sup', phone: '0901234567', email: 'bad mail' })
    )

    await assert.rejects(() => InvoiceAdjustment.replaceOne({}, { reason: 'x' }))
    await assert.rejects(() => InvoiceSettlement.findOneAndReplace({}, { note: 'x' }))
    const settlement = await InvoiceSettlement.create({
      invoiceId: invId,
      invoiceNumber: 'INV-IMM-01',
      customerId: c1._id,
      amount: 10_000,
    })
    await assert.rejects(() => settlement.deleteOne())
  })

  it('filters superseded events via $lookup in queryActiveEvents even across leadId changes', async () => {
    const pmA = await createUser('pm')
    const pmB = await createUser('pm')
    const projId = new mongoose.Types.ObjectId()

    const original = await FinancialEvent.create({
      projectId: projId,
      projectName: 'Ledger Test',
      leadId: pmA._id,
      eventType: 'SALE',
      isInitial: true,
      occurredAt: new Date(),
      lines: [],
    })
    const replacement = await FinancialEvent.create({
      projectId: projId,
      projectName: 'Ledger Test v2',
      leadId: pmB._id,
      supersedes: original._id,
      eventType: 'SALE',
      isInitial: true,
      occurredAt: new Date(),
      lines: [],
    })

    const active = await queryActiveEvents({ projectId: projId })
    assert.deepEqual(
      active.map((e) => String(e._id)),
      [String(replacement._id)]
    )
  })

  it('enforces Session TTL in authMiddleware, validates string fields on createStaffAccount, hides invoice existence, blocks PENDING_PAYMENT cancel ticket, preserves readAt, marks zero DRAFT paid, and guards workspace unlink', async () => {
    const admin = await loginAs('admin')
    const pmA = await loginAs('pm')
    const pmB = await loginAs('pm')

    // Expired session rejected even if JWT is valid
    const temp = await loginAs('dev')
    await Session.updateOne({ userId: temp.user._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } })
    expectStatus(await temp.get('/api/v1/auth/me'), 401)

    // createStaffAccount rejects non-string fields
    expectStatus(
      await admin.post('/api/v1/auth/users', {
        username: { bad: 1 },
        password: 'Password123!',
        email: 'ok@example.com',
        displayName: 'Test',
      }),
      400
    )

    // Out-of-scope caller gets 404 on createTicketOnBehalf whether invoice exists or not
    const customer = await createCustomer({ supportStaffIds: [pmA.user._id] })
    const service = await createService()
    const proj = expectStatus(
      await pmA.post('/api/v1/projects', {
        customerId: String(customer._id),
        projectName: 'cluster-d.vn',
        websiteDevFee: 0,
        serviceItems: [serviceItemOf(service)],
      }),
      201
    ).data
    const realInv = await Invoice.findOne({ projectId: proj._id }).lean()

    expectStatus(
      await pmB.post('/api/v1/tickets', {
        type: 'INVOICE_PAYMENT',
        customerId: String(customer._id),
        title: 'Probe real invoice',
        payload: { invoiceId: String(realInv._id), paymentMethod: 'CASH', amount: 1000 },
      }),
      404
    )
    expectStatus(
      await pmB.post('/api/v1/tickets', {
        type: 'INVOICE_PAYMENT',
        customerId: String(customer._id),
        title: 'Probe fake invoice',
        payload: { invoiceId: fakeId(), paymentMethod: 'CASH', amount: 1000 },
      }),
      404
    )

    // SERVICE_CANCEL ticket blocks PENDING_PAYMENT item
    expectStatus(
      await pmA.post('/api/v1/tickets', {
        type: 'SERVICE_CANCEL',
        customerId: String(customer._id),
        projectId: String(proj._id),
        title: 'Hủy gói chờ thanh toán',
        payload: { action: 'CANCEL', items: [{ itemId: String(proj.serviceItems[0]._id) }] },
      }),
      409
    )

    // markNotificationRead preserves original readAt
    const notif = await Notification.create({
      recipientType: 'user',
      recipientId: admin.user._id,
      type: 'TICKET_STATUS',
      title: 'Test',
      body: 'Body',
    })
    const first = await markNotificationRead({
      id: notif._id,
      recipientType: 'user',
      recipientId: admin.user._id,
    })
    await new Promise((r) => setTimeout(r, 20))
    const second = await markNotificationRead({
      id: notif._id,
      recipientType: 'user',
      recipientId: admin.user._id,
    })
    assert.equal(new Date(second.notification.readAt).getTime(), new Date(first.notification.readAt).getTime())

    // activateDraftProject marks coexisting zero-total DRAFT invoice as PAID
    const zeroDraft = await Invoice.create({
      invoiceNumber: 'INV-ZERO-COEXIST',
      projectId: proj._id,
      leadId: pmA.user._id,
      customerId: customer._id,
      sourceType: 'SALE',
      customerName: customer.fullName,
      projectName: proj.projectName,
      items: [],
      subtotal: 0,
      discountAmount: 0,
      vatAmount: 0,
      total: 0,
      paymentStatus: 'DRAFT',
    })
    await mongoose.connection.transaction(async (session) => {
      const paidInv = await Invoice.findById(realInv._id).session(session)
      paidInv.paymentStatus = 'PAID'
      paidInv.paidAt = new Date()
      await paidInv.save({ session })
      await activateDraftProject(paidInv, admin.user, session)
    })
    assert.equal((await Invoice.findById(zeroDraft._id).lean()).paymentStatus, 'PAID')

    // unlinkProject blocks non-admin LEAD who does not manage the linked project
    const ws = expectStatus(
      await admin.post('/api/v1/workspace', { name: 'Guarded WS', projectId: proj._id }),
      201
    ).data
    await Workspace.updateOne({ _id: ws._id }, { $inc: { __v: 1 } })
    expectStatus(
      await admin.post(`/api/v1/workspace/${ws._id}/members`, {
        userId: String(pmB.user._id),
        role: 'LEAD',
      }),
      201
    )
    expectStatus(await pmB.delete(`/api/v1/workspace/${ws._id}/project`), 403)
  })
})
