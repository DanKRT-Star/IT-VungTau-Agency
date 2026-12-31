import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import AuditLog from '../../models/AuditLog.js'
import Customer from '../../models/Customer.js'
import Invoice from '../../models/Invoice.js'
import InvoiceAdjustment from '../../models/InvoiceAdjustment.js'
import InvoiceSettlement from '../../models/InvoiceSettlement.js'
import Project from '../../models/Project.js'
import User from '../../models/User.js'
import Ticket from '../../modules/ticket/Ticket.js'
import TicketMessage from '../../modules/ticket/TicketMessage.js'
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
    post: (url, data) => api().post(url).set('Authorization', `Bearer ${body.accessToken}`).send(data),
    patch: (url, data) =>
      api().patch(url).set('Authorization', `Bearer ${body.accessToken}`).send(data),
  }
}

const createProjectAndInvoice = async ({
  customer,
  leadId,
  projectName = 'shop-demo.vn',
  projectStatus = 'DRAFT',
  invoiceNumber,
  paymentStatus = 'DRAFT',
  total = 5_000_000,
}) => {
  const project = await Project.create({
    projectName,
    customerId: customer._id,
    leadId,
    status: projectStatus,
    websiteDevFee: total,
    serviceItems: [],
  })
  const invoice = await Invoice.create({
    invoiceNumber,
    projectId: project._id,
    leadId,
    customerId: customer._id,
    sourceType: 'SALE',
    customerName: customer.fullName,
    customerPhone: customer.phone || '',
    customerEmail: customer.email || '',
    customerAddress: customer.address || '',
    projectName,
    items: [
      {
        description: 'Chi phí thiết kế website',
        quantity: 1,
        unit: 'gói',
        unitPrice: total,
        vatRate: 0,
        subtotal: total,
        discountAmount: 0,
        vatAmount: 0,
        total,
      },
    ],
    subtotal: total,
    discountAmount: 0,
    vatAmount: 0,
    total,
    paymentStatus,
    paidAt: paymentStatus === 'PAID' ? new Date() : null,
  })
  return { project, invoice }
}

describe('Portal Invoices & INVOICE_PAYMENT Ticket API', () => {
  useTestDB()

  let admin, pmA, pmB, sales, customerA, customerB, portalA, portalB

  beforeEach(async () => {
    admin = await loginAs('admin')
    pmA = await loginAs('pm')
    pmB = await loginAs('pm')
    sales = await loginAs('sales')

    customerA = await createCustomer({
      fullName: 'Khách A',
      phone: '0901111001',
      email: 'khacha@example.com',
      cccd: '079099001001',
      supportStaffIds: [pmA.user._id, sales.user._id],
    })
    customerB = await createCustomer({
      fullName: 'Khách B',
      phone: '0902222002',
      email: 'khachb@example.com',
      cccd: '079099002002',
      supportStaffIds: [pmB.user._id],
    })

    portalA = await portalLoginAs(admin, customerA, 'khacha')
    portalB = await portalLoginAs(admin, customerB, 'khachb')
  })

  it('lists only own invoices, merges DRAFT into UNPAID filter, and strips internal fields', async () => {
    const { invoice: draftInv } = await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      invoiceNumber: 'INV-A-001',
      paymentStatus: 'DRAFT',
      total: 3_000_000,
    })
    await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      invoiceNumber: 'INV-A-002',
      paymentStatus: 'PAID',
      projectStatus: 'ACTIVE',
      total: 2_000_000,
    })
    const { invoice: invB } = await createProjectAndInvoice({
      customer: customerB,
      leadId: pmB.user._id,
      invoiceNumber: 'INV-B-001',
      paymentStatus: 'UNPAID',
      total: 9_000_000,
    })

    const summary = expectStatus(await portalA.get('/api/v1/portal/invoices/summary'), 200).data
    assert.equal(summary.totalInvoices, 2)
    assert.equal(summary.unpaidCount, 1)
    assert.equal(summary.paidCount, 1)
    assert.equal(summary.unpaidAmount, 3_000_000)

    const unpaidList = expectStatus(
      await portalA.get('/api/v1/portal/invoices?paymentStatus=UNPAID'),
      200
    ).data
    assert.equal(unpaidList.length, 1)
    assert.equal(unpaidList[0].invoiceNumber, 'INV-A-001')
    assert.equal('leadId' in unpaidList[0], false)
    assert.equal('settlementSeq' in unpaidList[0], false)
    assert.equal('statusBeforeVoid' in unpaidList[0], false)

    const detail = expectStatus(await portalA.get(`/api/v1/portal/invoices/${draftInv._id}`), 200).data
    assert.equal(detail.invoiceNumber, 'INV-A-001')
    assert.equal('leadId' in detail, false)

    expectStatus(await portalA.get(`/api/v1/portal/invoices/${invB._id}`), 404)
  })

  it('validates proof fields, URL scheme, duplicates, ownership, and edit flow', async () => {
    const { invoice: invA } = await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      invoiceNumber: 'INV-VAL-01',
      paymentStatus: 'UNPAID',
    })
    const { invoice: invVoid } = await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      invoiceNumber: 'INV-VOID-01',
      paymentStatus: 'VOID',
    })
    const { invoice: invPaid } = await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      invoiceNumber: 'INV-PAID-01',
      paymentStatus: 'PAID',
      projectStatus: 'ACTIVE',
    })
    const { invoice: invB } = await createProjectAndInvoice({
      customer: customerB,
      leadId: pmB.user._id,
      invoiceNumber: 'INV-OTHER-01',
      paymentStatus: 'UNPAID',
    })

    // BANK_TRANSFER bắt buộc có ít nhất 1 thông tin đối soát
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'INVOICE_PAYMENT',
        title: 'Thanh toán thiếu đối soát',
        payload: { invoiceId: String(invA._id), paymentMethod: 'BANK_TRANSFER', amount: 5_000_000 },
      }),
      400
    )

    // Chặn proofUrl không phải http/https
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'INVOICE_PAYMENT',
        title: 'Link xấu',
        payload: {
          invoiceId: String(invA._id),
          paymentMethod: 'BANK_TRANSFER',
          amount: 5_000_000,
          proofUrl: 'javascript:alert(1)',
        },
      }),
      400
    )

    // Chặn hóa đơn khách khác, VOID, đã PAID đủ
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'INVOICE_PAYMENT',
        title: 'Trộm hóa đơn B',
        payload: { invoiceId: String(invB._id), paymentMethod: 'CASH', amount: 5_000_000 },
      }),
      404
    )
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'INVOICE_PAYMENT',
        title: 'HĐ hủy',
        payload: { invoiceId: String(invVoid._id), paymentMethod: 'CASH', amount: 5_000_000 },
      }),
      409
    )
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'INVOICE_PAYMENT',
        title: 'HĐ đã đủ',
        payload: { invoiceId: String(invPaid._id), paymentMethod: 'CASH', amount: 5_000_000 },
      }),
      409
    )

    // Tạo hợp lệ
    const created = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'INVOICE_PAYMENT',
        title: 'Xác nhận thanh toán INV-VAL-01',
        payload: {
          invoiceId: String(invA._id),
          paymentMethod: 'BANK_TRANSFER',
          amount: 5_000_000,
          paidAt: new Date().toISOString(),
          bankName: 'Vietcombank',
          senderName: 'Nguyen Van A',
          transactionRef: 'FT123456',
          transferNote: 'Thanh toan INV-VAL-01',
        },
      }),
      201
    ).data
    assert.equal(created.payload.invoiceNumber, 'INV-VAL-01')

    // Pending ticket được gắn trên danh sách hóa đơn khách
    const listAfter = expectStatus(await portalA.get('/api/v1/portal/invoices'), 200).data
    const listedInv = listAfter.find((i) => i.invoiceNumber === 'INV-VAL-01')
    assert.equal(listedInv.pendingPaymentTicket.ticketNumber, created.ticketNumber)

    // Chặn gửi trùng ticket thanh toán đang chờ xử lý
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'INVOICE_PAYMENT',
        title: 'Gửi trùng',
        payload: { invoiceId: String(invA._id), paymentMethod: 'CASH', amount: 5_000_000 },
      }),
      409
    )

    // Nhân viên yêu cầu bổ sung -> khách cập nhật lại -> chuyển về IN_REVIEW
    expectStatus(
      await sales.patch(`/api/v1/tickets/${created._id}/status`, {
        status: 'NEEDS_INFO',
        reason: 'Vui lòng gửi rõ mã giao dịch',
      }),
      200
    )
    const edited = expectStatus(
      await portalA.patch(`/api/v1/portal/tickets/${created._id}`, {
        payload: {
          paymentMethod: 'BANK_TRANSFER',
          amount: 5_000_000,
          paidAt: new Date().toISOString(),
          transactionRef: 'FT999999',
        },
      }),
      200
    ).data
    assert.equal(edited.status, 'IN_REVIEW')
    assert.equal(edited.payload.transactionRef, 'FT999999')
  })

  it('enforces permissions, cross-control, and atomically marks DRAFT invoice PAID + activates project', async () => {
    const { project, invoice } = await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      projectName: 'activate-me.vn',
      projectStatus: 'DRAFT',
      invoiceNumber: 'INV-ACT-01',
      paymentStatus: 'DRAFT',
      total: 4_000_000,
    })

    // PM A tạo hộ ticket -> PM A không thể tự duyệt (cross-control)
    const createdByPm = expectStatus(
      await pmA.post('/api/v1/tickets', {
        type: 'INVOICE_PAYMENT',
        customerId: String(customerA._id),
        title: 'Xác nhận chuyển khoản INV-ACT-01',
        payload: {
          invoiceId: String(invoice._id),
          paymentMethod: 'BANK_TRANSFER',
          amount: 4_000_000,
          paidAt: new Date().toISOString(),
          transactionRef: 'FT888',
        },
      }),
      201
    ).data

    expectStatus(
      await pmA.patch(`/api/v1/tickets/${createdByPm._id}/status`, { status: 'APPROVED' }),
      403
    )
    // Sales không có invoice.update_payment -> 403
    expectStatus(
      await sales.patch(`/api/v1/tickets/${createdByPm._id}/status`, { status: 'APPROVED' }),
      403
    )
    // PM B không phụ trách dự án/hóa đơn này -> 404/403
    const pmBRes = await pmB.patch(`/api/v1/tickets/${createdByPm._id}/status`, {
      status: 'APPROVED',
    })
    assert.ok([403, 404].includes(pmBRes.status))

    // Admin duyệt -> Invoice PAID, Project ACTIVE, Ticket DONE + usedAt + audit + system message
    const approved = expectStatus(
      await admin.patch(`/api/v1/tickets/${createdByPm._id}/status`, {
        status: 'APPROVED',
        reviewNote: 'Đã nhận đủ 4tr',
      }),
      200
    ).data
    assert.equal(approved.status, 'DONE')
    assert.ok(approved.usedAt)

    const updatedInvoice = await Invoice.findById(invoice._id).lean()
    assert.equal(updatedInvoice.paymentStatus, 'PAID')
    assert.ok(updatedInvoice.paidAt)

    const updatedProject = await Project.findById(project._id).lean()
    assert.equal(updatedProject.status, 'ACTIVE')

    const sysMsgs = await TicketMessage.find({ ticketId: createdByPm._id, authorType: 'system' }).lean()
    assert.equal(sysMsgs.length, 1)
    assert.ok(sysMsgs[0].body.includes('INV-ACT-01'))

    const logs = await AuditLog.find({ targetId: invoice._id, action: 'INVOICE_PAYMENT_STATUS_UPDATE' }).lean()
    assert.equal(logs.length, 1)

    // Không thể duyệt lại ticket đã hoàn thành
    expectStatus(
      await admin.patch(`/api/v1/tickets/${createdByPm._id}/status`, { status: 'APPROVED' }),
      400
    )
  })

  it('returns 409 if invoice was already paid manually, and supports positive adjustment balance payment', async () => {
    const { invoice: unpaidInv } = await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      invoiceNumber: 'INV-RACE-01',
      paymentStatus: 'UNPAID',
      total: 1_000_000,
    })

    const ticket1 = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'INVOICE_PAYMENT',
        title: 'Đã chuyển tiền INV-RACE-01',
        payload: {
          invoiceId: String(unpaidInv._id),
          paymentMethod: 'CASH',
          amount: 1_000_000,
        },
      }),
      201
    ).data

    // Thanh toán thủ công trước khi duyệt ticket -> ticket tự động đóng DONE (M5), duyệt lại trả 400
    expectStatus(
      await admin.patch(`/api/v1/invoices/${unpaidInv._id}/payment-status`, {
        paymentStatus: 'PAID',
      }),
      200
    )
    const closedTicket = await Ticket.findById(ticket1._id).lean()
    assert.equal(closedTicket.status, 'DONE')
    assert.ok(closedTicket.usedAt)
    expectStatus(
      await admin.patch(`/api/v1/tickets/${ticket1._id}/status`, { status: 'APPROVED' }),
      400
    )

    // Tạo hóa đơn đã thanh toán kèm phiếu điều chỉnh tăng 500.000
    const { project, invoice: paidInv } = await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      projectStatus: 'ACTIVE',
      invoiceNumber: 'INV-BAL-01',
      paymentStatus: 'PAID',
      total: 2_000_000,
    })
    await InvoiceAdjustment.create({
      adjustmentNumber: 'ADJ-BAL-01',
      invoiceId: paidInv._id,
      invoiceNumber: paidInv.invoiceNumber,
      projectId: project._id,
      projectName: project.projectName,
      leadId: pmA.user._id,
      customerId: customerA._id,
      reason: 'Nâng cấp gói',
      before: { subtotal: 2_000_000, discountAmount: 0, vatAmount: 0, total: 2_000_000 },
      after: { subtotal: 2_500_000, discountAmount: 0, vatAmount: 0, total: 2_500_000 },
      delta: { subtotal: 500_000, discountAmount: 0, vatAmount: 0, total: 500_000 },
    })

    const balTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'INVOICE_PAYMENT',
        title: 'Thanh toán chênh lệch INV-BAL-01',
        payload: {
          invoiceId: String(paidInv._id),
          paymentMethod: 'BANK_TRANSFER',
          amount: 500_000,
          paidAt: new Date().toISOString(),
          transactionRef: 'FT-BAL-500K',
        },
      }),
      201
    ).data
    assert.equal(balTicket.payload.paymentKind, 'BALANCE')
    assert.equal(balTicket.payload.expectedAmount, 500_000)

    const doneBal = expectStatus(
      await pmA.patch(`/api/v1/tickets/${balTicket._id}/status`, { status: 'APPROVED' }),
      200
    ).data
    assert.equal(doneBal.status, 'DONE')

    const settlements = await InvoiceSettlement.find({ invoiceId: paidInv._id }).lean()
    assert.equal(settlements.length, 1)
    assert.equal(settlements[0].amount, 500_000)

    // Balance về 0 trên portal
    const detailAfter = expectStatus(
      await portalA.get(`/api/v1/portal/invoices/${paidInv._id}`),
      200
    ).data
    assert.equal(detailAfter.balance, 0)
  })

  it('lists eligible invoices for creating INVOICE_PAYMENT tickets on behalf with strict scoping', async () => {
    const dev = await loginAs('dev')
    const { invoice: draftInv } = await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      invoiceNumber: 'INV-ELIG-DRAFT',
      paymentStatus: 'DRAFT',
      total: 3_000_000,
    })
    const { invoice: unpaidInv } = await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      invoiceNumber: 'INV-ELIG-UNPAID',
      paymentStatus: 'UNPAID',
      total: 1_500_000,
    })
    const { project: balProj, invoice: balInv } = await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      projectStatus: 'ACTIVE',
      invoiceNumber: 'INV-ELIG-BAL',
      paymentStatus: 'PAID',
      total: 2_000_000,
    })
    await InvoiceAdjustment.create({
      adjustmentNumber: 'ADJ-ELIG-01',
      invoiceId: balInv._id,
      invoiceNumber: balInv.invoiceNumber,
      projectId: balProj._id,
      projectName: balProj.projectName,
      leadId: pmA.user._id,
      customerId: customerA._id,
      reason: 'Phụ thu',
      before: { subtotal: 2_000_000, discountAmount: 0, vatAmount: 0, total: 2_000_000 },
      after: { subtotal: 2_300_000, discountAmount: 0, vatAmount: 0, total: 2_300_000 },
      delta: { subtotal: 300_000, discountAmount: 0, vatAmount: 0, total: 300_000 },
    })
    await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      projectStatus: 'ACTIVE',
      invoiceNumber: 'INV-ELIG-PAID',
      paymentStatus: 'PAID',
      total: 500_000,
    })
    await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      invoiceNumber: 'INV-ELIG-VOID',
      paymentStatus: 'VOID',
      total: 800_000,
    })

    // Tạo sẵn 1 ticket chờ xử lý cho unpaidInv để kiểm tra pendingPaymentTicket
    const pendingTk = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'INVOICE_PAYMENT',
        title: 'Chờ duyệt INV-ELIG-UNPAID',
        payload: {
          invoiceId: String(unpaidInv._id),
          paymentMethod: 'CASH',
          amount: 1_500_000,
        },
      }),
      201
    ).data

    // Sales phụ trách khách A (dù không có invoice.view) vẫn lấy được danh sách hóa đơn để tạo ticket hộ
    const salesList = expectStatus(
      await sales.get(`/api/v1/tickets/eligible-invoices?customerId=${customerA._id}`),
      200
    ).data
    assert.equal(salesList.length, 3)
    const byNum = new Map(salesList.map((inv) => [inv.invoiceNumber, inv]))
    assert.equal(byNum.get('INV-ELIG-DRAFT').expectedAmount, 3_000_000)
    assert.equal(byNum.get('INV-ELIG-DRAFT').paymentKind, 'INVOICE')
    assert.equal(byNum.get('INV-ELIG-DRAFT').pendingPaymentTicket, null)
    assert.equal(byNum.get('INV-ELIG-UNPAID').pendingPaymentTicket.ticketNumber, pendingTk.ticketNumber)
    assert.equal(byNum.get('INV-ELIG-BAL').expectedAmount, 300_000)
    assert.equal(byNum.get('INV-ELIG-BAL').paymentKind, 'BALANCE')
    assert.equal('leadId' in byNum.get(draftInv.invoiceNumber), false)
    assert.equal(byNum.has('INV-ELIG-PAID'), false)
    assert.equal(byNum.has('INV-ELIG-VOID'), false)

    // Sales tạo hộ ticket cho DRAFT invoice thành công, và không thể tự duyệt
    const createdBySales = expectStatus(
      await sales.post('/api/v1/tickets', {
        type: 'INVOICE_PAYMENT',
        customerId: String(customerA._id),
        title: 'Khách báo đã CK INV-ELIG-DRAFT',
        payload: {
          invoiceId: String(draftInv._id),
          paymentMethod: 'BANK_TRANSFER',
          amount: 3_000_000,
          paidAt: new Date().toISOString(),
          transactionRef: 'FT-SALES-01',
        },
      }),
      201
    ).data
    assert.equal(createdBySales.payload.invoiceNumber, 'INV-ELIG-DRAFT')

    // PM B không phụ trách khách A / hóa đơn A -> 404; Dev không có ticket.create -> 403
    expectStatus(
      await pmB.get(`/api/v1/tickets/eligible-invoices?customerId=${customerA._id}`),
      404
    )
    expectStatus(
      await dev.get(`/api/v1/tickets/eligible-invoices?customerId=${customerA._id}`),
      403
    )
    expectStatus(await admin.get('/api/v1/tickets/eligible-invoices?customerId=bad-id'), 400)
  })

  it('guards stale expectedAmount/mismatched amount (M4), duplicate active index (M5), self-pay bypass (M6), and invoice.update_payment route access', async () => {
    const { invoice: staleInv } = await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      invoiceNumber: 'INV-M4-01',
      paymentStatus: 'UNPAID',
      total: 2_000_000,
    })

    // M4: amount khác invoice.total không có ghi chú xác nhận -> 409
    const partialTk = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'INVOICE_PAYMENT',
        title: 'Chuyển thiếu INV-M4-01',
        payload: {
          invoiceId: String(staleInv._id),
          paymentMethod: 'CASH',
          amount: 1_500_000,
        },
      }),
      201
    ).data
    expectStatus(
      await admin.patch(`/api/v1/tickets/${partialTk._id}/status`, { status: 'APPROVED' }),
      409
    )
    // Giả lập hóa đơn đổi giá sau lúc tạo ticket -> expectedAmount lệch -> 409 kể cả có ghi chú
    const staleDoc = await Invoice.findById(staleInv._id)
    staleDoc.total = 2_500_000
    staleDoc.$locals.allowProjectCorrection = true
    await staleDoc.save()
    expectStatus(
      await admin.patch(`/api/v1/tickets/${partialTk._id}/status`, {
        status: 'APPROVED',
        reviewNote: 'Cố duyệt khi giá đã đổi',
      }),
      409
    )

    // M5: tạo song song 2 ticket INVOICE_PAYMENT cùng hóa đơn -> unique partial index chặn chỉ 1 thành công
    const { invoice: dupInv } = await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      invoiceNumber: 'INV-M5-01',
      paymentStatus: 'UNPAID',
      total: 1_000_000,
    })
    const [r1, r2] = await Promise.all([
      portalA.post('/api/v1/portal/tickets', {
        type: 'INVOICE_PAYMENT',
        title: 'Race 1',
        payload: { invoiceId: String(dupInv._id), paymentMethod: 'CASH', amount: 1_000_000 },
      }),
      portalA.post('/api/v1/portal/tickets', {
        type: 'INVOICE_PAYMENT',
        title: 'Race 2',
        payload: { invoiceId: String(dupInv._id), paymentMethod: 'CASH', amount: 1_000_000 },
      }),
    ])
    assert.deepEqual([r1.status, r2.status].sort((a, b) => a - b), [201, 409])

    // M6: pmA tự tạo ticket INVOICE_PAYMENT thì không được tự gọi PATCH /invoices/:id/payment-status
    const { invoice: selfInv } = await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      invoiceNumber: 'INV-M6-01',
      paymentStatus: 'UNPAID',
      total: 1_200_000,
    })
    expectStatus(
      await pmA.post('/api/v1/tickets', {
        type: 'INVOICE_PAYMENT',
        customerId: String(customerA._id),
        title: 'PM tạo hộ INV-M6-01',
        payload: { invoiceId: String(selfInv._id), paymentMethod: 'CASH', amount: 1_200_000 },
      }),
      201
    )
    expectStatus(
      await pmA.patch(`/api/v1/invoices/${selfInv._id}/payment-status`, { paymentStatus: 'PAID' }),
      403
    )

    // M6 cũng chặn settlement dương nếu chính người tạo ticket đang chờ gọi thẳng
    const { project: balProj, invoice: balInv } = await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      projectStatus: 'ACTIVE',
      invoiceNumber: 'INV-M6-BAL',
      paymentStatus: 'PAID',
      total: 1_000_000,
    })
    await InvoiceAdjustment.create({
      adjustmentNumber: 'ADJ-M6-BAL',
      invoiceId: balInv._id,
      invoiceNumber: balInv.invoiceNumber,
      projectId: balProj._id,
      projectName: balProj.projectName,
      leadId: pmA.user._id,
      customerId: customerA._id,
      reason: 'Phụ thu',
      before: { subtotal: 1_000_000, discountAmount: 0, vatAmount: 0, total: 1_000_000 },
      after: { subtotal: 1_200_000, discountAmount: 0, vatAmount: 0, total: 1_200_000 },
      delta: { subtotal: 200_000, discountAmount: 0, vatAmount: 0, total: 200_000 },
    })
    expectStatus(
      await pmA.post('/api/v1/tickets', {
        type: 'INVOICE_PAYMENT',
        customerId: String(customerA._id),
        title: 'PM tạo hộ chênh lệch',
        payload: { invoiceId: String(balInv._id), paymentMethod: 'CASH', amount: 200_000 },
      }),
      201
    )
    expectStatus(
      await pmA.post(`/api/v1/invoices/${balInv._id}/settlements`, { expectedAmount: 200_000 }),
      403
    )

    // LOW ticketRoutes: user chỉ có ticket.view + ticket.view_all + invoice.update_payment + project.view_all vẫn duyệt được INVOICE_PAYMENT
    const approver = await loginAs('dev')
    await User.updateOne(
      { _id: approver.user._id },
      { $set: { permissions: ['ticket.view', 'ticket.view_all', 'invoice.update_payment', 'project.view_all'] } }
    )
    const { invoice: routeInv } = await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      invoiceNumber: 'INV-ROUTE-01',
      paymentStatus: 'UNPAID',
      total: 500_000,
    })
    const routeTk = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'INVOICE_PAYMENT',
        title: 'Duyệt bằng invoice.update_payment',
        payload: { invoiceId: String(routeInv._id), paymentMethod: 'CASH', amount: 500_000 },
      }),
      201
    ).data
    const approvedByCustom = expectStatus(
      await approver.patch(`/api/v1/tickets/${routeTk._id}/status`, { status: 'APPROVED' }),
      200
    ).data
    assert.equal(approvedByCustom.status, 'DONE')
  })
})
