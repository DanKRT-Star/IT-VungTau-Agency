import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import Customer from '../../models/Customer.js'
import Invoice from '../../models/Invoice.js'
import InvoiceAdjustment from '../../models/InvoiceAdjustment.js'
import { getActiveProjectEvents } from '#domain/ledger.js'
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
    post: (url, data) => api().post(url).set('Authorization', `Bearer ${body.accessToken}`).send(data),
  }
}

const ledgerTotals = async (projectId) => {
  const events = await getActiveProjectEvents(projectId)
  let revenue = 0
  let cost = 0
  for (const ev of events) {
    if (ev.eventType === 'CHURN') continue
    for (const line of ev.lines || []) {
      revenue += Number(line.revenue || 0)
      cost += Number(line.cost || 0)
    }
  }
  return { revenue: Math.round(revenue), cost: Math.round(cost), profit: Math.round(revenue - cost) }
}

describe('Revenue & invoice cash-basis accuracy', () => {
  useTestDB()

  let admin, pm, customer

  beforeEach(async () => {
    admin = await loginAs('admin')
    pm = await loginAs('pm')
    customer = await createCustomer({
      supportStaffIds: [pm.user._id],
    })
  })

  it('defers ADJUSTMENT ledger updates until settlement/refund completes, handles reversal and multiple edits, and updates stats balances accurately', async () => {
    const project = expectStatus(
      await admin.post('/api/v1/projects', {
        customerId: String(customer._id),
        projectName: 'Accuracy Web',
        leadId: String(pm.user._id),
        websiteDevFee: 10_000_000,
        websiteDevCost: 3_000_000,
        serviceItems: [],
      }),
      201
    ).data
    const invoice = await Invoice.findOne({ projectId: project._id })

    // 1. Chưa thu tiền: doanh thu = 0
    assert.deepEqual(await ledgerTotals(project._id), { revenue: 0, cost: 0, profit: 0 })

    // 2. Xác nhận thu 10tr -> doanh thu = 10tr, giá vốn = 3tr, lợi nhuận = 7tr
    expectStatus(
      await admin.patch(`/api/v1/invoices/${invoice._id}/payment-status`, {
        paymentStatus: 'PAID',
      }),
      200
    )
    assert.deepEqual(await ledgerTotals(project._id), {
      revenue: 10_000_000,
      cost: 3_000_000,
      profit: 7_000_000,
    })

    // 3. Sửa tăng phí 10tr -> 12tr, giá vốn 3tr -> 3.5tr (CHƯA thu thêm 2tr)
    expectStatus(
      await admin.put(`/api/v1/projects/${project._id}`, {
        websiteDevFee: 12_000_000,
        websiteDevCost: 3_500_000,
        defaultReason: 'Thêm tính năng',
      }),
      200
    )
    // Sổ cái vẫn phải đúng thực thu 10tr (không cộng khống 2tr chưa thu!)
    assert.deepEqual(await ledgerTotals(project._id), {
      revenue: 10_000_000,
      cost: 3_000_000,
      profit: 7_000_000,
    })
    const adj1 = await InvoiceAdjustment.findOne({ invoiceId: invoice._id }).lean()
    assert.equal(adj1.hasLedgerSnapshot, true)

    let stats = expectStatus(await admin.get('/api/v1/stats/overview'), 200).data
    assert.equal(stats.summary.revenue, 10_000_000)
    assert.equal(stats.invoices.outstandingNow.adjustmentDueCount, 1)
    assert.equal(stats.invoices.outstandingNow.adjustmentDueAmount, 2_000_000)
    assert.equal(stats.invoices.outstandingNow.amount, 2_000_000)
    assert.equal(stats.invoices.inPeriod.paidAmount, 10_000_000)
    assert.equal(stats.invoices.inPeriod.collectibleAmount, 12_000_000)

    // 4. Sửa ngược về 10tr, 3tr khi chưa thu -> số dư về 0, không phát sinh bút toán giả
    expectStatus(
      await admin.put(`/api/v1/projects/${project._id}`, {
        websiteDevFee: 10_000_000,
        websiteDevCost: 3_000_000,
        defaultReason: 'Hủy phần thêm',
      }),
      200
    )
    assert.deepEqual(await ledgerTotals(project._id), {
      revenue: 10_000_000,
      cost: 3_000_000,
      profit: 7_000_000,
    })
    stats = expectStatus(await admin.get('/api/v1/stats/overview'), 200).data
    assert.equal(stats.invoices.outstandingNow.amount, 0)

    // 5. Tăng lại lên 12tr, 3.5tr rồi THU THÊM 2tr -> sổ cái cập nhật đúng 12tr, 3.5tr
    expectStatus(
      await admin.put(`/api/v1/projects/${project._id}`, {
        websiteDevFee: 12_000_000,
        websiteDevCost: 3_500_000,
        defaultReason: 'Chốt thêm tính năng',
      }),
      200
    )
    assert.equal((await ledgerTotals(project._id)).revenue, 10_000_000)
    expectStatus(
      await admin.post(`/api/v1/invoices/${invoice._id}/settlements`, {
        expectedAmount: 2_000_000,
      }),
      200
    )
    assert.deepEqual(await ledgerTotals(project._id), {
      revenue: 12_000_000,
      cost: 3_500_000,
      profit: 8_500_000,
    })

    // 6. Hủy lần thu thêm -> doanh thu quay lại đúng 10tr, số dư quay lại +2tr
    expectStatus(
      await admin.post(`/api/v1/invoices/${invoice._id}/settlements/reverse`, {
        reason: 'Ghi nhầm',
      }),
      200
    )
    assert.deepEqual(await ledgerTotals(project._id), {
      revenue: 10_000_000,
      cost: 3_000_000,
      profit: 7_000_000,
    })

    // 7. Thu lại 2tr -> 12tr, rồi giảm xuống 9tr (chưa hoàn 3tr) -> vẫn là 12tr và báo cần hoàn 3tr
    expectStatus(
      await admin.post(`/api/v1/invoices/${invoice._id}/settlements`, {
        expectedAmount: 2_000_000,
      }),
      200
    )
    expectStatus(
      await admin.put(`/api/v1/projects/${project._id}`, {
        websiteDevFee: 9_000_000,
        websiteDevCost: 2_500_000,
        defaultReason: 'Giảm hạng mục',
      }),
      200
    )
    assert.deepEqual(await ledgerTotals(project._id), {
      revenue: 12_000_000,
      cost: 3_500_000,
      profit: 8_500_000,
    })
    stats = expectStatus(await admin.get('/api/v1/stats/overview'), 200).data
    assert.equal(stats.invoices.outstandingNow.refundDueCount, 1)
    assert.equal(stats.invoices.outstandingNow.refundDueAmount, 3_000_000)

    // 8. Hoàn 3tr -> sổ cái cập nhật đúng 9tr, 2.5tr; tỷ lệ thu hóa đơn = 100%
    expectStatus(
      await admin.post(`/api/v1/invoices/${invoice._id}/settlements`, {
        expectedAmount: -3_000_000,
      }),
      200
    )
    assert.deepEqual(await ledgerTotals(project._id), {
      revenue: 9_000_000,
      cost: 2_500_000,
      profit: 6_500_000,
    })
    stats = expectStatus(await admin.get('/api/v1/stats/overview'), 200).data
    assert.equal(stats.summary.revenue, 9_000_000)
    assert.equal(stats.invoices.outstandingNow.refundDueCount, 0)
    assert.equal(stats.invoices.outstandingNow.amount, 0)
    assert.equal(stats.invoices.inPeriod.paidAmount, 9_000_000)
    assert.equal(stats.invoices.inPeriod.collectibleAmount, 9_000_000)
    assert.equal(stats.invoices.inPeriod.collectionRatePct, 100)
  })

  it('updates cost directly when only cost changes on a settled project with no adjustment', async () => {
    const project = expectStatus(
      await admin.post('/api/v1/projects', {
        customerId: String(customer._id),
        projectName: 'Cost Edit Web',
        leadId: String(pm.user._id),
        websiteDevFee: 10_000_000,
        websiteDevCost: 3_000_000,
        serviceItems: [],
      }),
      201
    ).data
    const invoice = await Invoice.findOne({ projectId: project._id })
    expectStatus(
      await admin.patch(`/api/v1/invoices/${invoice._id}/payment-status`, {
        paymentStatus: 'PAID',
      }),
      200
    )

    expectStatus(
      await admin.put(`/api/v1/projects/${project._id}`, {
        websiteDevCost: 4_000_000,
        defaultReason: 'Điều chỉnh giá vốn thực tế',
      }),
      200
    )
    assert.equal(await InvoiceAdjustment.countDocuments({ invoiceId: invoice._id }), 0)
    assert.deepEqual(await ledgerTotals(project._id), {
      revenue: 10_000_000,
      cost: 4_000_000,
      profit: 6_000_000,
    })
  })

  it('books manual QR ticket approval revenue on actual transfer date payload.paidAt', async () => {
    const project = expectStatus(
      await admin.post('/api/v1/projects', {
        customerId: String(customer._id),
        projectName: 'Backdated Transfer Web',
        leadId: String(pm.user._id),
        websiteDevFee: 5_000_000,
        websiteDevCost: 1_000_000,
        serviceItems: [],
      }),
      201
    ).data
    const issuedAt = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000)
    const transferDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000)
    const invoice = await Invoice.findOne({ projectId: project._id })
    await Invoice.collection.updateOne({ _id: invoice._id }, { $set: { issuedAt } })

    const portalRes = await portalLoginAs(admin, customer, 'revcustportal')
    const ticket = expectStatus(
      await portalRes.post('/api/v1/portal/tickets', {
        type: 'INVOICE_PAYMENT',
        title: 'Xác nhận chuyển khoản',
        payload: {
          invoiceId: String(invoice._id),
          amount: 5_000_000,
          paymentMethod: 'BANK_TRANSFER',
          paidAt: transferDate.toISOString(),
          transactionRef: 'FT270102TEST',
        },
      }),
      201
    ).data

    expectStatus(
      await admin.patch(`/api/v1/tickets/${ticket._id}/status`, {
        status: 'APPROVED',
        reviewNote: 'Đã kiểm tra sao kê',
      }),
      200
    )
    const freshInv = await Invoice.findById(invoice._id).lean()
    assert.ok(Math.abs(new Date(freshInv.paidAt).getTime() - transferDate.getTime()) < 1000)
    const events = await getActiveProjectEvents(project._id)
    const sale = events.find((ev) => ev.eventType === 'SALE' && ev.isInitial)
    assert.ok(sale)
    assert.ok(Math.abs(new Date(sale.occurredAt).getTime() - transferDate.getTime()) < 1000)
  })
})
