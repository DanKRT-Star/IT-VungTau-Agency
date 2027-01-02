import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import FinancialEvent from '../../models/FinancialEvent.js'
import Invoice from '../../models/Invoice.js'
import Project from '../../models/Project.js'
import Service from '../../models/Service.js'
import Ticket from '../../modules/ticket/Ticket.js'
import {
  useTestDB,
  api,
  loginAs,
  createCustomer,
  createService,
  createVendor,
  serviceItemOf,
  expectStatus,
} from '../setup/apiHelpers.js'
import TicketMessage from '../../modules/ticket/TicketMessage.js'

const PORTAL_PASSWORD = 'PortalPassword123!'

const portalLoginAs = async (admin, customer, username) => {
  expectStatus(
    await admin.post(`/api/v1/customers/${customer._id}/portal-account`, {
      username,
      password: PORTAL_PASSWORD,
    }),
    201
  )
  const { default: Customer } = await import('../../models/Customer.js')
  await Customer.updateOne({ _id: customer._id }, { $set: { mustChangePassword: false } })
  const res = await api().post('/api/v1/portal/auth/signin').send({
    username,
    password: PORTAL_PASSWORD,
  })
  const body = expectStatus(res, 200)
  return {
    token: body.accessToken,
    customer: body.customer,
    get: (url) => api().get(url).set('Authorization', `Bearer ${body.accessToken}`),
    post: (url, data) => api().post(url).set('Authorization', `Bearer ${body.accessToken}`).send(data),
    patch: (url, data) =>
      api().patch(url).set('Authorization', `Bearer ${body.accessToken}`).send(data),
  }
}

const approveTicket = async (approver, ticketId) => {
  const res = expectStatus(
    await approver.patch(`/api/v1/tickets/${ticketId}/status`, {
      status: 'APPROVED',
      reviewNote: 'Đồng ý thực hiện',
    }),
    200
  )
  assert.equal(res.data.status, 'APPROVED')
  return res.data
}

describe('Phase 4 — Service & Project Ticket Enforcement', () => {
  useTestDB()

  let prevFlag
  let admin, admin2, pm, sales, customerA, customerB, portalA, service

  before(() => {
    prevFlag = process.env.REQUIRE_SERVICE_TICKET
    process.env.REQUIRE_SERVICE_TICKET = 'true'
  })

  after(() => {
    if (prevFlag === undefined) delete process.env.REQUIRE_SERVICE_TICKET
    else process.env.REQUIRE_SERVICE_TICKET = prevFlag
  })

  beforeEach(async () => {
    process.env.REQUIRE_SERVICE_TICKET = 'true'
    admin = await loginAs('admin')
    admin2 = await loginAs('admin')
    pm = await loginAs('pm')
    sales = await loginAs('sales')

    customerA = await createCustomer({
      fullName: 'Công ty Hải Âu',
      phone: '0901234567',
      email: 'haiau@example.com',
      supportStaffIds: [pm.user._id, sales.user._id],
    })
    customerB = await createCustomer({
      fullName: 'Công ty Sao Mai',
      phone: '0907654321',
      email: 'saomai@example.com',
      supportStaffIds: [pm.user._id, sales.user._id],
    })
    portalA = await portalLoginAs(admin, customerA, 'haiau')
    const vendor = await createVendor()
    service = await createService({
      name: 'Hosting NVMe',
      code: 'HOST',
      packages: [
        {
          vendorId: vendor._id,
          packageName: 'Pro',
          costPrice: 120000,
          sellingPrice: 300000,
          vatRate: 10,
          unitPeriod: 'MONTH',
        },
      ],
    })
  })

  const createApprovedProject = async (extraItems = [serviceItemOf(service)]) => {
    const ticketRes = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Tạo dự án website Hải Âu',
        payload: {
          projectName: 'Website Hải Âu',
          websiteDevFee: 5000000,
          items: extraItems.map((item) => ({
            packageId: String(item.packageId),
            duration: item.duration,
          })),
        },
      }),
      201
    )
    await approveTicket(admin, ticketRes.data._id)

    const projectRes = expectStatus(
      await admin.post('/api/v1/projects', {
        customerId: String(customerA._id),
        projectName: 'Website Hải Âu',
        leadId: String(pm.user._id),
        websiteDevFee: 5000000,
        serviceItems: extraItems,
        ticketId: ticketRes.data._id,
      }),
      201
    )

    const inv = await Invoice.findOne({ projectId: projectRes.data._id })
    expectStatus(
      await admin.patch(`/api/v1/invoices/${inv._id}/payment-status`, { paymentStatus: 'PAID' }),
      200
    )
    const freshProject = expectStatus(await admin.get(`/api/v1/projects/${projectRes.data._id}`), 200)
    return { project: freshProject.data, ticket: ticketRes.data }
  }

  it('exposes ticket config and safe portal catalog without costPrice or vendorId', async () => {
    const cfg = expectStatus(await pm.get('/api/v1/tickets/config'), 200)
    assert.equal(cfg.data.requireServiceTicket, true)

    const catalog = expectStatus(await portalA.get('/api/v1/portal/catalog'), 200)
    assert.equal(catalog.data.length, 1)
    assert.equal(catalog.data[0].name, 'Hosting NVMe')
    const pkg = catalog.data[0].packages[0]
    assert.equal(pkg.sellingPrice, 300000)
    assert.equal(pkg.vatRate, 10)
    assert.equal('costPrice' in pkg, false)
    assert.equal('vendorId' in catalog.data[0], false)
    assert.equal('vendorId' in pkg, false)
  })

  it('requires Admin-approved PROJECT_CREATE ticket, enforces maker-checker, and consumes atomically once', async () => {
    // Không có ticket -> chặn
    expectStatus(
      await pm.post('/api/v1/projects', {
        customerId: String(customerA._id),
        projectName: 'Web không ticket',
        websiteDevFee: 1000000,
      }),
      400
    )

    // Admin tạo thay khách -> chính Admin đó không tự duyệt được (maker-checker)
    const staffTicket = expectStatus(
      await admin.post('/api/v1/tickets', {
        customerId: String(customerA._id),
        type: 'PROJECT_CREATE',
        title: 'Tạo dự án theo cuộc gọi',
        payload: {
          projectName: 'Landing Page',
          websiteDevFee: 2000000,
          items: [{ packageId: String(service.packages[0]._id), duration: 12 }],
        },
      }),
      201
    )
    assert.equal(staffTicket.data.payload.estimatedTotal, 2000000 + Math.round(300000 * 12 * 1.1))
    assert.ok(staffTicket.data.payload.priceDisclaimer)

    // PM không có quyền duyệt PROJECT_CREATE
    expectStatus(
      await pm.patch(`/api/v1/tickets/${staffTicket.data._id}/status`, { status: 'APPROVED' }),
      403
    )
    // Người tạo không tự duyệt
    expectStatus(
      await admin.patch(`/api/v1/tickets/${staffTicket.data._id}/status`, { status: 'APPROVED' }),
      403
    )
    // Admin khác duyệt được
    await approveTicket(admin2, staffTicket.data._id)

    // Gửi 2 request tạo dự án song song bằng cùng 1 ticket -> chỉ 1 thành công
    const payload = {
      customerId: String(customerA._id),
      projectName: 'Landing Page',
      leadId: String(pm.user._id),
      websiteDevFee: 2000000,
      serviceItems: [serviceItemOf(service, { duration: 12 })],
      ticketId: staffTicket.data._id,
    }
    const results = await Promise.all([admin.post('/api/v1/projects', payload), admin.post('/api/v1/projects', payload)])
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409])

    const doneTicket = await Ticket.findById(staffTicket.data._id).lean()
    assert.equal(doneTicket.status, 'DONE')
    assert.ok(doneTicket.usedAt)
    assert.ok(doneTicket.projectId)

    // Dùng lại ticket đã hoàn tất -> 409
    expectStatus(await admin.post('/api/v1/projects', payload), 409)
  })

  it('issues deferred SALE invoice on SERVICE_ADD approval, blocks manual execution, and auto-adds item on payment', async () => {
    const { project } = await createApprovedProject([])
    const { project: otherProject } = await createApprovedProject([])

    // Thiếu ticket -> 400
    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items`, {
        items: [serviceItemOf(service)],
      }),
      400
    )

    // Tạo ticket gắn với otherProject -> không dùng được cho project
    const ticketRes = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_ADD',
        projectId: String(otherProject._id),
        title: 'Thêm gói hosting',
        payload: {
          items: [{ packageId: String(service.packages[0]._id), duration: 1 }],
        },
      }),
      201
    )
    const approvedTicket = await approveTicket(pm, ticketRes.data._id)
    assert.ok(approvedTicket.payload.invoiceId)
    assert.ok(approvedTicket.payload.invoiceNumber)

    // Ticket đã xuất hóa đơn không được hiện trong danh sách unused=true để chọn thủ công
    const unusedList = expectStatus(await pm.get('/api/v1/tickets?unused=true&type=SERVICE_ADD'), 200).data
    assert.equal(
      unusedList.some((t) => String(t._id) === String(ticketRes.data._id)),
      false
    )

    // Hóa đơn SALE UNPAID được tạo ngay, dự án chưa được thêm gói, chưa ghi sổ cái FinancialEvent
    const addInvoice = await Invoice.findById(approvedTicket.payload.invoiceId).lean()
    assert.ok(addInvoice)
    assert.equal(addInvoice.sourceType, 'SALE')
    assert.equal(addInvoice.paymentStatus, 'UNPAID')
    assert.equal(addInvoice.appliedAt, null)
    assert.equal(addInvoice.pendingAction?.type, 'SERVICE_ADD')
    assert.equal(
      (await Project.findById(otherProject._id).lean()).serviceItems.length,
      0
    )
    assert.equal(
      await FinancialEvent.countDocuments({ invoiceId: addInvoice._id }),
      0
    )

    // Portal DTO không được lộ costPrice / vendorId / pendingAction.items
    const portalInvoices = expectStatus(await portalA.get('/api/v1/portal/invoices'), 200).data
    const portalAddInv = portalInvoices.find((inv) => String(inv._id) === String(addInvoice._id))
    assert.ok(portalAddInv)
    assert.equal(portalAddInv.pendingActionType, 'SERVICE_ADD')
    assert.equal(portalAddInv.pendingActionApplied, false)
    assert.equal('pendingAction' in portalAddInv, false)
    assert.equal(JSON.stringify(portalAddInv).includes('costPrice'), false)
    assert.equal(JSON.stringify(portalAddInv).includes('vendorId'), false)

    // Không dùng được ticket cho project khác (400) hoặc thực thi thủ công lên đúng project (409)
    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items`, {
        items: [serviceItemOf(service)],
        ticketId: ticketRes.data._id,
      }),
      400
    )
    expectStatus(
      await pm.post(`/api/v1/projects/${otherProject._id}/items`, {
        items: [serviceItemOf(service)],
        ticketId: ticketRes.data._id,
      }),
      409
    )

    // Thanh toán hóa đơn -> tự động thêm gói, ghi FinancialEvent, cập nhật appliedAt & đóng ticket DONE
    expectStatus(
      await admin.patch(`/api/v1/invoices/${addInvoice._id}/payment-status`, {
        paymentStatus: 'PAID',
      }),
      200
    )

    const updatedOtherProject = await Project.findById(otherProject._id).lean()
    assert.equal(updatedOtherProject.serviceItems.length, 1)
    assert.equal(updatedOtherProject.serviceItems[0].packageName, 'Pro')
    assert.equal(
      `${updatedOtherProject.serviceItems[0]._id}:sale`,
      String(addInvoice.items[0].lineId)
    )

    const paidInvoice = await Invoice.findById(addInvoice._id).lean()
    assert.ok(paidInvoice.appliedAt)
    assert.equal(
      await FinancialEvent.countDocuments({ invoiceId: addInvoice._id }),
      1
    )

    const updatedTicket = await Ticket.findById(ticketRes.data._id).lean()
    assert.equal(updatedTicket.status, 'DONE')
    assert.ok(updatedTicket.usedAt)

    // Không hỗ trợ chuyển PAID -> UNPAID (400)
    expectStatus(
      await admin.patch(`/api/v1/invoices/${addInvoice._id}/payment-status`, {
        paymentStatus: 'UNPAID',
      }),
      400
    )
    assert.equal((await Invoice.findById(addInvoice._id).lean()).paymentStatus, 'PAID')
  })

  it('issues locked-price RENEWAL invoice on SERVICE_RENEW approval and auto-renews via SePay webhook or static QR ticket approval', async () => {
    const sepayEnvKeys = [
      'SEPAY_ENABLED',
      'SEPAY_API_KEY',
      'SEPAY_BANK_NAME',
      'SEPAY_BANK_BIN',
      'SEPAY_VA_ACCOUNT_NO',
      'SEPAY_ACCOUNT_NAME',
      'SEPAY_MONTHLY_LIMIT',
    ]
    const savedEnv = Object.fromEntries(sepayEnvKeys.map((k) => [k, process.env[k]]))
    process.env.SEPAY_ENABLED = 'true'
    process.env.SEPAY_API_KEY = 'test-ticket-sepay-key'
    process.env.SEPAY_BANK_NAME = 'BIDV'
    process.env.SEPAY_BANK_BIN = '970418'
    process.env.SEPAY_VA_ACCOUNT_NO = '96247ITVT99'
    process.env.SEPAY_ACCOUNT_NAME = 'NGUYEN VAN A'
    process.env.SEPAY_MONTHLY_LIMIT = '45'

    try {
      const { project } = await createApprovedProject()
      const item = project.serviceItems[0]
      const initialEndDate = new Date(item.endDate).getTime()

      // Thiếu ticket -> chặn cả 2 endpoint gia hạn
      expectStatus(
        await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/renew`, { duration: 1 }),
        400
      )
      expectStatus(
        await pm.post(`/api/v1/projects/${project._id}/items/renew`, {
          items: [{ itemId: item._id, duration: 1 }],
        }),
        400
      )

      const ticketSingle = expectStatus(
        await portalA.post('/api/v1/portal/tickets', {
          type: 'SERVICE_RENEW',
          projectId: String(project._id),
          title: 'Gia hạn gói Pro 1 tháng',
          payload: {
            items: [{ itemId: String(item._id), duration: 1 }],
          },
        }),
        201
      )
      assert.equal(ticketSingle.data.payload.estimatedSellingPrice, undefined)
      assert.equal(ticketSingle.data.payload.items[0].estimatedSellingPrice, 300000)

      // Đổi giá danh mục thành 450.000 TRƯỚC lúc duyệt -> hóa đơn khóa giá 450.000
      await Service.updateOne(
        { _id: service._id, 'packages._id': service.packages[0]._id },
        { $set: { 'packages.$.sellingPrice': 450000 } }
      )

      const approvedSingle = await approveTicket(pm, ticketSingle.data._id)
      const invSingle = await Invoice.findById(approvedSingle.payload.invoiceId).lean()
      assert.ok(invSingle)
      assert.equal(invSingle.sourceType, 'RENEWAL')
      assert.equal(invSingle.paymentStatus, 'UNPAID')
      assert.equal(invSingle.appliedAt, null)
      assert.equal(invSingle.items[0].unitPrice, 450000)

      // Chưa thanh toán nên gói chưa được gia hạn
      assert.equal((await Project.findById(project._id).lean()).serviceItems[0].renewals.length, 0)

      // Đổi giá danh mục thành 600.000 SAU lúc duyệt -> hóa đơn cũ vẫn giữ nguyên 450.000
      await Service.updateOne(
        { _id: service._id, 'packages._id': service.packages[0]._id },
        { $set: { 'packages.$.sellingPrice': 600000 } }
      )

      // Không cho thực thi thủ công ticket đã xuất hóa đơn
      expectStatus(
        await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/renew`, {
          duration: 1,
          ticketId: ticketSingle.data._id,
        }),
        409
      )

      // Portal tạo QR động SePay -> webhook xác nhận -> tự động gia hạn với giá đã khóa 450.000
      const intentRes = expectStatus(
        await portalA.post(`/api/v1/portal/invoices/${invSingle._id}/payment-intent`),
        200
      ).data
      const webhookRes = expectStatus(
        await api()
          .post('/api/v1/payments/sepay/webhook')
          .set('Authorization', 'Apikey test-ticket-sepay-key')
          .send({
            id: 778899,
            gateway: 'BIDV',
            transactionDate: '2026-12-30 10:00:00',
            accountNumber: '7660296971',
            subAccount: '96247ITVT99',
            transferType: 'in',
            transferAmount: invSingle.total,
            referenceCode: 'MBVCB.RENEW1',
            content: `TT ${intentRes.paymentCode}`,
          }),
        200
      ).data
      assert.equal(webhookRes.status, 'MATCHED')

      const projectAfterSePay = await Project.findById(project._id).lean()
      assert.equal(projectAfterSePay.serviceItems[0].renewals.length, 1)
      assert.equal(projectAfterSePay.serviceItems[0].renewals[0].sellingPrice, 450000)
      assert.ok(new Date(projectAfterSePay.serviceItems[0].endDate).getTime() > initialEndDate)
      assert.equal(
        `${item._id}:renewal:${projectAfterSePay.serviceItems[0].renewals[0]._id}`,
        String(invSingle.items[0].lineId)
      )
      assert.equal(await FinancialEvent.countDocuments({ invoiceId: invSingle._id }), 1)
      assert.ok((await Invoice.findById(invSingle._id).lean()).appliedAt)
      assert.equal((await Ticket.findById(ticketSingle.data._id).lean()).status, 'DONE')

      // Không hỗ trợ chuyển PAID -> UNPAID (400)
      expectStatus(
        await admin.patch(`/api/v1/invoices/${invSingle._id}/payment-status`, {
          paymentStatus: 'UNPAID',
        }),
        400
      )
      assert.equal((await Invoice.findById(invSingle._id).lean()).paymentStatus, 'PAID')

      // Ticket gia hạn thứ 2: thanh toán qua QR tĩnh (ticket INVOICE_PAYMENT) -> duyệt -> tự động gia hạn theo giá 600.000
      const ticketBatch = expectStatus(
        await sales.post('/api/v1/tickets', {
          customerId: String(customerA._id),
          projectId: String(project._id),
          type: 'SERVICE_RENEW',
          title: 'Gia hạn theo Zalo',
          payload: {
            items: [{ itemId: String(item._id), duration: 2 }],
          },
        }),
        201
      )
      const approvedBatch = await approveTicket(pm, ticketBatch.data._id)
      const invBatch = await Invoice.findById(approvedBatch.payload.invoiceId).lean()
      assert.equal(invBatch.items[0].unitPrice, 600000)

      const payTicket = expectStatus(
        await portalA.post('/api/v1/portal/tickets', {
          type: 'INVOICE_PAYMENT',
          title: `Xác nhận thanh toán ${invBatch.invoiceNumber}`,
          payload: {
            invoiceId: String(invBatch._id),
            paymentMethod: 'BANK_TRANSFER',
            amount: invBatch.total,
            transactionRef: 'FT-STATIC-RENEW-2',
          },
        }),
        201
      ).data
      expectStatus(
        await admin.patch(`/api/v1/tickets/${payTicket._id}/status`, {
          status: 'APPROVED',
          reviewNote: 'Đã nhận tiền chuyển khoản QR tĩnh',
        }),
        200
      )

      const projectAfterStatic = await Project.findById(project._id).lean()
      assert.equal(projectAfterStatic.serviceItems[0].renewals.length, 2)
      assert.equal(projectAfterStatic.serviceItems[0].renewals[1].sellingPrice, 600000)
      assert.equal(await FinancialEvent.countDocuments({ invoiceId: invBatch._id }), 1)
      assert.ok((await Invoice.findById(invBatch._id).lean()).appliedAt)
      assert.equal((await Ticket.findById(ticketBatch.data._id).lean()).status, 'DONE')
      assert.equal((await Ticket.findById(payTicket._id).lean()).status, 'DONE')

      // Ticket gia hạn đã duyệt chưa thanh toán bị hủy -> hóa đơn đi kèm tự động chuyển VOID
      const ticketCancel = expectStatus(
        await portalA.post('/api/v1/portal/tickets', {
          type: 'SERVICE_RENEW',
          projectId: String(project._id),
          title: 'Gia hạn nhưng đổi ý',
          payload: {
            items: [{ itemId: String(item._id), duration: 1 }],
          },
        }),
        201
      )
      const approvedCancel = await approveTicket(pm, ticketCancel.data._id)
      expectStatus(
        await pm.patch(`/api/v1/tickets/${ticketCancel.data._id}/status`, {
          status: 'CANCELLED',
          reason: 'Khách đổi ý không gia hạn',
        }),
        200
      )
      assert.equal(
        (await Invoice.findById(approvedCancel.payload.invoiceId).lean()).paymentStatus,
        'VOID'
      )

      // Hóa đơn deferred chưa thanh toán vẫn cho phép voidUncollectedInvoices hủy dự án mà không lỗi thiếu FinancialEvent
      const ticketProjCancel = expectStatus(
        await portalA.post('/api/v1/portal/tickets', {
          type: 'SERVICE_RENEW',
          projectId: String(project._id),
          title: 'Gia hạn trước khi hủy dự án',
          payload: {
            items: [{ itemId: String(item._id), duration: 1 }],
          },
        }),
        201
      )
      const approvedProjCancel = await approveTicket(pm, ticketProjCancel.data._id)
      expectStatus(
        await admin.patch(`/api/v1/projects/${project._id}/status`, {
          status: 'CANCELLED',
          reason: 'Khách ngừng vận hành',
        }),
        200
      )
      assert.equal(
        (await Invoice.findById(approvedProjCancel.payload.invoiceId).lean()).paymentStatus,
        'VOID'
      )
    } finally {
      for (const key of sepayEnvKeys) {
        if (savedEnv[key] === undefined) delete process.env[key]
        else process.env[key] = savedEnv[key]
      }
    }
  })

  it('uses SePay txDate (bank transfer time) when applying renewal on delayed webhook retry', async () => {
    const sepayEnvKeys = [
      'SEPAY_ENABLED',
      'SEPAY_API_KEY',
      'SEPAY_BANK_NAME',
      'SEPAY_BANK_BIN',
      'SEPAY_VA_ACCOUNT_NO',
      'SEPAY_ACCOUNT_NAME',
      'SEPAY_MONTHLY_LIMIT',
    ]
    const savedEnv = Object.fromEntries(sepayEnvKeys.map((k) => [k, process.env[k]]))
    process.env.SEPAY_ENABLED = 'true'
    process.env.SEPAY_API_KEY = 'test-ticket-sepay-retry-key'
    process.env.SEPAY_BANK_NAME = 'BIDV'
    process.env.SEPAY_BANK_BIN = '970418'
    process.env.SEPAY_VA_ACCOUNT_NO = '96247ITVT88'
    process.env.SEPAY_ACCOUNT_NAME = 'NGUYEN VAN A'
    process.env.SEPAY_MONTHLY_LIMIT = '45'

    try {
      const renewViaWebhook = async ({ initialEndIso, txDateStr, txId }) => {
        const { project } = await createApprovedProject()
        const item = project.serviceItems[0]
        await Project.updateOne(
          { _id: project._id, 'serviceItems._id': item._id },
          { $set: { 'serviceItems.$.endDate': new Date(initialEndIso) } }
        )

        const tk = expectStatus(
          await portalA.post('/api/v1/portal/tickets', {
            type: 'SERVICE_RENEW',
            projectId: String(project._id),
            title: `Gia hạn retry ${txId}`,
            payload: { items: [{ itemId: String(item._id), duration: 1 }] },
          }),
          201
        )
        const approved = await approveTicket(pm, tk.data._id)
        const inv = await Invoice.findById(approved.payload.invoiceId).lean()
        const intent = expectStatus(
          await portalA.post(`/api/v1/portal/invoices/${inv._id}/payment-intent`),
          200
        ).data
        const hook = expectStatus(
          await api()
            .post('/api/v1/payments/sepay/webhook')
            .set('Authorization', 'Apikey test-ticket-sepay-retry-key')
            .send({
              id: txId,
              gateway: 'BIDV',
              transactionDate: txDateStr,
              accountNumber: '7660296971',
              subAccount: '96247ITVT88',
              transferType: 'in',
              transferAmount: inv.total,
              referenceCode: `RETRY-${txId}`,
              content: `TT ${intent.paymentCode}`,
            }),
          200
        ).data
        assert.equal(hook.status, 'MATCHED')
        const updatedProj = await Project.findById(project._id).lean()
        return updatedProj.serviceItems[0].renewals[0]
      }

      const pad = (n) => String(n).padStart(2, '0')
      const toVnDateStr = (ms) => {
        const vn = new Date(ms + 7 * 60 * 60 * 1000)
        return `${vn.getUTCFullYear()}-${pad(vn.getUTCMonth() + 1)}-${pad(vn.getUTCDate())} ${pad(vn.getUTCHours())}:${pad(vn.getUTCMinutes())}:${pad(vn.getUTCSeconds())}`
      }
      const addOneMonthIso = (date) => {
        const vn = new Date(date.getTime() + 7 * 60 * 60 * 1000)
        const day = vn.getUTCDate()
        vn.setUTCDate(1)
        vn.setUTCMonth(vn.getUTCMonth() + 1)
        const lastDay = new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth() + 1, 0)).getUTCDate()
        vn.setUTCDate(Math.min(day, lastDay))
        return new Date(vn.getTime() - 7 * 60 * 60 * 1000).toISOString()
      }

      // 1. Khách chuyển tiền TRƯỚC hạn (10 giờ trước, hạn là 2 giờ trước) dù webhook đến trễ -> cộng từ hạn cũ
      const baseMs = Math.floor(Date.now() / 1000) * 1000
      const txBeforeMs = baseMs - 10 * 60 * 60 * 1000
      const endBeforeDate = new Date(baseMs - 2 * 60 * 60 * 1000)
      const beforeExpiry = await renewViaWebhook({
        initialEndIso: endBeforeDate.toISOString(),
        txDateStr: toVnDateStr(txBeforeMs),
        txId: 990001,
      })
      assert.equal(beforeExpiry.renewedAt.toISOString(), new Date(txBeforeMs).toISOString())
      assert.equal(beforeExpiry.newEndDate.toISOString(), addOneMonthIso(endBeforeDate))

      // 2. Khách chuyển tiền SAU khi quá hạn (2 giờ trước, hạn là 18 giờ trước) -> cộng từ txDate
      const txAfterMs = baseMs - 2 * 60 * 60 * 1000
      const endAfterDate = new Date(baseMs - 18 * 60 * 60 * 1000)
      const afterExpiry = await renewViaWebhook({
        initialEndIso: endAfterDate.toISOString(),
        txDateStr: toVnDateStr(txAfterMs),
        txId: 990002,
      })
      assert.equal(afterExpiry.renewedAt.toISOString(), new Date(txAfterMs).toISOString())
      assert.equal(afterExpiry.newEndDate.toISOString(), addOneMonthIso(new Date(txAfterMs)))
    } finally {
      for (const key of sepayEnvKeys) {
        if (savedEnv[key] === undefined) delete process.env[key]
        else process.env[key] = savedEnv[key]
      }
    }
  })

  it('requires SERVICE_CANCEL ticket with matching action for cancel and undo-cancel', async () => {
    const { project } = await createApprovedProject()
    const item = project.serviceItems[0]

    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/cancel`, { reason: 'Dừng' }),
      400
    )

    const cancelTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_CANCEL',
        projectId: String(project._id),
        title: 'Yêu cầu hủy gói Pro',
        payload: { action: 'CANCEL', items: [{ itemId: String(item._id) }] },
      }),
      201
    )
    await approveTicket(pm, cancelTicket.data._id)

    const cancelled = expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/cancel`, {
        reason: 'Không còn nhu cầu',
        ticketId: cancelTicket.data._id,
      }),
      200
    )
    assert.equal(cancelled.data.serviceItems[0].cancelAtEnd, true)

    // Không có ticket -> chặn undo-cancel
    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/undo-cancel`, {}),
      400
    )

    // Không cho tạo trùng ticket CANCEL khi gói đã lên lịch hủy cuối kỳ
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_CANCEL',
        projectId: String(project._id),
        title: 'Hủy nhầm',
        payload: { action: 'CANCEL', items: [{ itemId: String(item._id) }] },
      }),
      409
    )

    // Ticket CANCEL không dùng được cho undo-cancel
    const wrongActionTicket = await Ticket.create({
      ticketNumber: `TK-WRONG-${Date.now()}`,
      type: 'SERVICE_CANCEL',
      customerId: project.customerId?._id ?? project.customerId,
      projectId: project._id,
      title: 'Hủy nhầm',
      payload: { action: 'CANCEL', items: [{ itemId: String(item._id) }] },
      createdByType: 'customer',
      createdByCustomerId: project.customerId?._id ?? project.customerId,
      status: 'APPROVED',
      reviewedBy: pm.user._id,
      reviewedAt: new Date(),
    })
    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/undo-cancel`, {
        ticketId: String(wrongActionTicket._id),
      }),
      400
    )

    const undoTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_CANCEL',
        projectId: String(project._id),
        title: 'Rút yêu cầu hủy gói Pro',
        payload: { action: 'UNDO_CANCEL', items: [{ itemId: String(item._id) }] },
      }),
      201
    )
    await approveTicket(pm, undoTicket.data._id)

    const undone = expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/undo-cancel`, {
        ticketId: undoTicket.data._id,
      }),
      200
    )
    assert.equal(undone.data.serviceItems[0].cancelAtEnd, false)
  })

  it('always locks PUT /projects/:id serviceItems on non-DRAFT and restricts renewal deletion to admin with reason', async () => {
    // Kể cả khi tắt flag REQUIRE_SERVICE_TICKET
    process.env.REQUIRE_SERVICE_TICKET = 'false'

    const { project } = await createApprovedProject()
    const item = project.serviceItems[0]
    assert.equal(project.status, 'ACTIVE')

    // Sửa tên dự án không đụng serviceItems -> cho phép
    expectStatus(
      await pm.put(`/api/v1/projects/${project._id}`, { projectName: 'Website Hải Âu v2' }),
      200
    )

    // Gửi serviceItems giống hệt -> vẫn cho phép (không ghi đè)
    expectStatus(
      await pm.put(`/api/v1/projects/${project._id}`, {
        projectName: 'Website Hải Âu v3',
        serviceItems: [
          {
            _id: item._id,
            serviceId: item.serviceId?._id || item.serviceId,
            vendorId: item.vendorId?._id || item.vendorId,
            packageId: item.packageId,
            packageName: item.packageName,
            duration: item.duration,
            durationUnit: item.durationUnit,
            costPrice: item.costPrice,
            sellingPrice: item.sellingPrice,
            vatRate: item.vatRate,
            startDate: item.startDate,
            endDate: item.endDate,
          },
        ],
      }),
      200
    )

    // Cố bỏ gói hoặc đổi giá gói trên dự án ACTIVE -> chặn 400
    expectStatus(await pm.put(`/api/v1/projects/${project._id}`, { serviceItems: [] }), 400)
    expectStatus(
      await pm.put(`/api/v1/projects/${project._id}`, {
        serviceItems: [
          {
            _id: item._id,
            serviceId: item.serviceId?._id || item.serviceId,
            vendorId: item.vendorId?._id || item.vendorId,
            packageId: item.packageId,
            packageName: 'Tên bị sửa',
            duration: item.duration,
            durationUnit: item.durationUnit,
            startDate: item.startDate,
          },
        ],
      }),
      400
    )

    // Khi flag=false, gia hạn trực tiếp xuất hóa đơn chờ thanh toán; thanh toán xong mới có renewal; xóa gia hạn vẫn chỉ Admin + bắt buộc lý do
    const renewRes = expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/renew`, { duration: 1 }),
      200
    )
    assert.equal(renewRes.deferred, true)
    assert.equal(renewRes.data.serviceItems[0].renewals.length, 0)
    expectStatus(
      await pm.patch(`/api/v1/invoices/${renewRes.invoice._id}/payment-status`, {
        paymentStatus: 'PAID',
      }),
      200
    )
    const renewedProject = expectStatus(await pm.get(`/api/v1/projects/${project._id}`), 200).data
    const renewal = renewedProject.serviceItems[0].renewals[0]
    expectStatus(
      await pm.delete(`/api/v1/projects/${project._id}/items/${item._id}/renewals/${renewal._id}`, {
        reason: 'Nhập nhầm',
      }),
      403
    )
    expectStatus(
      await admin.delete(`/api/v1/projects/${project._id}/items/${item._id}/renewals/${renewal._id}`, {}),
      400
    )
    expectStatus(
      await admin.delete(`/api/v1/projects/${project._id}/items/${item._id}/renewals/${renewal._id}`, {
        reason: 'Nhập nhầm số tháng',
      }),
      200
    )

    // Khi flag=false: thêm gói trực tiếp xuất hóa đơn chờ thanh toán; thanh toán xong mới thêm gói; ticket SERVICE_ADD đã xuất hóa đơn vẫn chặn thực thi tay (409)
    const addedRes = expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items`, {
        items: [serviceItemOf(service)],
      }),
      200
    )
    assert.equal(addedRes.deferred, true)
    expectStatus(
      await pm.patch(`/api/v1/invoices/${addedRes.invoice._id}/payment-status`, {
        paymentStatus: 'PAID',
      }),
      200
    )
    const afterAddProject = expectStatus(await pm.get(`/api/v1/projects/${project._id}`), 200).data
    const secondItem = afterAddProject.serviceItems[afterAddProject.serviceItems.length - 1]

    const ticketRes = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_ADD',
        projectId: String(project._id),
        title: 'Thêm gói khi flag tắt',
        payload: { items: [{ packageId: String(service.packages[0]._id), duration: 1 }] },
      }),
      201
    )
    await approveTicket(pm, ticketRes.data._id)

    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items`, {
        items: [serviceItemOf(service)],
        ticketId: ticketRes.data._id,
      }),
      409
    )

    // Khi flag=false nhưng truyền ticket SERVICE_CANCEL -> vẫn kiểm tra và tiêu thụ 1 lần
    const cancelTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_CANCEL',
        projectId: String(project._id),
        title: 'Hủy gói khi flag tắt',
        payload: { action: 'CANCEL', items: [{ itemId: String(item._id) }] },
      }),
      201
    )
    await approveTicket(pm, cancelTicket.data._id)
    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/cancel`, {
        reason: 'Không còn nhu cầu',
        ticketId: cancelTicket.data._id,
      }),
      200
    )
    assert.equal((await Ticket.findById(cancelTicket.data._id).lean()).status, 'DONE')
    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${secondItem._id}/cancel`, {
        reason: 'Thử dùng lại',
        ticketId: cancelTicket.data._id,
      }),
      409
    )

    // Dự án DRAFT vẫn sửa serviceItems được khi flag=false
    const draft = expectStatus(
      await admin.post('/api/v1/projects', {
        customerId: String(customerB._id),
        projectName: 'Dự án nháp',
        websiteDevFee: 1000000,
        serviceItems: [serviceItemOf(service)],
      }),
      201
    )
    assert.equal(draft.data.status, 'DRAFT')
    expectStatus(await admin.put(`/api/v1/projects/${draft.data._id}`, { serviceItems: [] }), 200)
    assert.equal((await Project.findById(draft.data._id)).serviceItems.length, 0)
  })

  it('validates hasExistingDomain choice and domain package pairing on PROJECT_CREATE tickets', async () => {
    const vendor = await createVendor()
    const domainService = await createService({
      name: 'Tên miền',
      code: 'DOMAIN',
      packages: [
        {
          vendorId: vendor._id,
          packageName: 'Tên miền .com',
          costPrice: 200000,
          sellingPrice: 350000,
          vatRate: 10,
          unitPeriod: 'YEAR',
        },
        {
          vendorId: vendor._id,
          packageName: 'Tên miền .vn',
          costPrice: 500000,
          sellingPrice: 750000,
          vatRate: 10,
          unitPeriod: 'YEAR',
        },
      ],
    })
    const comPkg = domainService.packages[0]
    const vnPkg = domainService.packages[1]

    // Non-boolean hasExistingDomain -> 400
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Sai kiểu dữ liệu',
        payload: { hasExistingDomain: 'yes', projectName: 'shop.vn' },
      }),
      400
    )

    // Đã có tên miền nhưng sai định dạng -> 400
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Tên miền sai định dạng',
        payload: { hasExistingDomain: true, projectName: 'shop không hợp lệ' },
      }),
      400
    )

    // Đã có tên miền nhưng lại chọn gói tên miền -> 400
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Dư gói tên miền',
        payload: {
          hasExistingDomain: true,
          projectName: 'example-shop.vn',
          items: [{ packageId: String(comPkg._id), duration: 1 }],
        },
      }),
      400
    )

    // Đã có tên miền hợp lệ -> 201
    const existingRes = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Web dùng miền sẵn',
        payload: {
          hasExistingDomain: true,
          projectName: 'example-shop.vn',
          websiteDevFee: 4000000,
          items: [{ packageId: String(service.packages[0]._id), duration: 12 }],
        },
      }),
      201
    )
    assert.equal(existingRes.data.payload.hasExistingDomain, true)
    assert.equal(existingRes.data.payload.projectName, 'example-shop.vn')

    // Chưa có tên miền nhưng thiếu hoặc sai tên gốc -> 400
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Thiếu tên gốc',
        payload: {
          hasExistingDomain: false,
          domainBaseName: 'shop abc!',
          items: [{ packageId: String(comPkg._id), duration: 1 }],
        },
      }),
      400
    )

    // Chưa có tên miền và không chọn gói tên miền (khi danh mục có dịch vụ tên miền) -> 400
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Thiếu gói miền',
        payload: {
          hasExistingDomain: false,
          domainBaseName: 'shop-abc',
          items: [{ packageId: String(service.packages[0]._id), duration: 12 }],
        },
      }),
      400
    )

    // Chưa có tên miền nhưng chọn 2 gói tên miền -> 400
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Quá nhiều gói miền',
        payload: {
          hasExistingDomain: false,
          domainBaseName: 'shop-abc',
          items: [
            { packageId: String(comPkg._id), duration: 1 },
            { packageId: String(vnPkg._id), duration: 1 },
          ],
        },
      }),
      400
    )

    // Chưa có tên miền hợp lệ + 1 gói miền -> 201 và tự ghép tên miền chuẩn + không lộ costPrice/vendorId
    const newDomainRes = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Đăng ký web và miền mới',
        payload: {
          hasExistingDomain: false,
          domainBaseName: 'shop-abc',
          websiteDevFee: 5000000,
          items: [{ packageId: String(vnPkg._id), duration: 2 }],
        },
      }),
      201
    )
    assert.equal(newDomainRes.data.payload.hasExistingDomain, false)
    assert.equal(newDomainRes.data.payload.domainBaseName, 'shop-abc')
    assert.equal(newDomainRes.data.payload.projectName, 'shop-abc.vn')
    assert.equal(newDomainRes.data.payload.items[0].packageName, 'shop-abc.vn')
    assert.equal('costPrice' in newDomainRes.data.payload.items[0], false)
    assert.equal('vendorId' in newDomainRes.data.payload.items[0], false)
    assert.equal(
      newDomainRes.data.payload.estimatedTotal,
      5000000 + Math.round(750000 * 2 * 1.1)
    )
  })

  it('enforces strict payload matching, blocks manual DONE on execution tickets, bumps __v, and guards ticket/project endpoints', async () => {
    const { project } = await createApprovedProject([serviceItemOf(service, { duration: 1 })])
    const item = project.serviceItems[0]

    // Empty items bị chặn ở cả 3 loại ticket dịch vụ
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_ADD',
        projectId: String(project._id),
        title: 'Thêm rỗng',
        payload: { items: [] },
      }),
      400
    )
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_RENEW',
        projectId: String(project._id),
        title: 'Gia hạn rỗng',
        payload: { items: [] },
      }),
      400
    )
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_CANCEL',
        projectId: String(project._id),
        title: 'Hủy rỗng',
        payload: { action: 'CANCEL', items: [] },
      }),
      400
    )

    // PROJECT_CREATE: lệch phí web hoặc lệch gói đều bị chặn 400
    const projTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Dự án khớp chuẩn',
        payload: {
          projectName: 'Web chuẩn',
          websiteDevFee: 3000000,
          items: [{ packageId: String(service.packages[0]._id), duration: 1 }],
        },
      }),
      201
    )
    await approveTicket(admin, projTicket.data._id)
    expectStatus(
      await admin.post('/api/v1/projects', {
        customerId: String(customerA._id),
        projectName: 'Web chuẩn',
        websiteDevFee: 9000000,
        serviceItems: [serviceItemOf(service, { duration: 1 })],
        ticketId: projTicket.data._id,
      }),
      400
    )
    expectStatus(
      await admin.post('/api/v1/projects', {
        customerId: String(customerA._id),
        projectName: 'Web chuẩn',
        websiteDevFee: 3000000,
        serviceItems: [serviceItemOf(service, { duration: 12 })],
        ticketId: projTicket.data._id,
      }),
      400
    )

    // Không thể đốt thủ công ticket thực thi APPROVED -> DONE
    expectStatus(
      await admin.patch(`/api/v1/tickets/${projTicket.data._id}/status`, { status: 'DONE' }),
      400
    )

    // SERVICE_ADD đã xuất hóa đơn -> không cho thực thi thủ công (409)
    const addTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_ADD',
        projectId: String(project._id),
        title: 'Thêm gói 1 tháng',
        payload: { items: [{ packageId: String(service.packages[0]._id), duration: 1 }] },
      }),
      201
    )
    await approveTicket(pm, addTicket.data._id)
    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items`, {
        items: [serviceItemOf(service, { duration: 12 })],
        ticketId: addTicket.data._id,
      }),
      409
    )

    // SERVICE_RENEW đã xuất hóa đơn -> không cho thực thi thủ công (409)
    const renewTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_RENEW',
        projectId: String(project._id),
        title: 'Gia hạn 1 tháng',
        payload: { items: [{ itemId: String(item._id), duration: 1 }] },
      }),
      201
    )
    await approveTicket(pm, renewTicket.data._id)
    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/renew`, {
        duration: 12,
        ticketId: renewTicket.data._id,
      }),
      409
    )

    // SERVICE_CANCEL: ticket thiếu payload.action hoặc khác itemId bị chặn
    const missingActionId = (
      await Ticket.create({
        ticketNumber: 'TK-20261229-NOACT1',
        type: 'SERVICE_CANCEL',
        customerId: customerA._id,
        projectId: project._id,
        title: 'Legacy thiếu action',
        payload: { items: [{ itemId: item._id, packageName: item.packageName }] },
        createdByType: 'customer',
        createdByCustomerId: customerA._id,
        status: 'APPROVED',
      })
    )._id
    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/cancel`, {
        ticketId: String(missingActionId),
      }),
      400
    )

    // consumeTicketAtomically phải tăng __v để bản đọc cũ không ghi đè DONE -> CANCELLED
    const staleDoc = await Ticket.findById(projTicket.data._id)
    const oldVersion = staleDoc.__v
    expectStatus(
      await admin.post('/api/v1/projects', {
        customerId: String(customerA._id),
        projectName: 'Web chuẩn',
        leadId: String(pm.user._id),
        websiteDevFee: 3000000,
        serviceItems: [serviceItemOf(service, { duration: 1 })],
        ticketId: projTicket.data._id,
      }),
      201
    )
    const freshDoc = await Ticket.findById(projTicket.data._id)
    assert.equal(freshDoc.status, 'DONE')
    assert.ok(freshDoc.__v > oldVersion)
    staleDoc.status = 'CANCELLED'
    await assert.rejects(() => staleDoc.save(), { name: 'VersionError' })

    // PATCH /tickets/:id/status: user không có quyền ticket bị 403; approver thiếu ticket.view không nhận PII/ghi chú nội bộ
    const dev = await loginAs('dev')
    expectStatus(
      await dev.patch(`/api/v1/tickets/${renewTicket.data._id}/status`, { status: 'CANCELLED', reason: 'Nope' }),
      403
    )

    const approverOnly = await loginAs('pm', {
      permissions: ['ticket.approve_service', 'ticket.view_all'],
    })
    const noteTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_ADD',
        projectId: String(project._id),
        title: 'Ticket có ghi chú nội bộ',
        payload: { items: [{ packageId: String(service.packages[0]._id), duration: 2 }] },
      }),
      201
    )
    await TicketMessage.create({
      ticketId: noteTicket.data._id,
      authorType: 'user',
      authorUserId: admin.user._id,
      authorName: admin.user.displayName,
      body: 'Ghi chú mật nội bộ',
      isInternalNote: true,
    })
    const limitedRes = expectStatus(
      await approverOnly.patch(`/api/v1/tickets/${noteTicket.data._id}/status`, {
        status: 'APPROVED',
      }),
      200
    )
    assert.equal(limitedRes.data.status, 'APPROVED')
    assert.equal('messages' in limitedRes.data, false)
    assert.equal('customer' in limitedRes.data, false)

    // GET /projects/:id: leadId thiếu quyền project.view bị 403; pm không còn là lead bị 404 (ẩn tồn tại)
    const leadWithoutView = await loginAs('pm', {
      permissions: ['project.lead'],
    })
    await Project.updateOne({ _id: project._id }, { $set: { leadId: leadWithoutView.user._id } })
    expectStatus(await leadWithoutView.get(`/api/v1/projects/${project._id}`), 403)
    expectStatus(await pm.get(`/api/v1/projects/${project._id}`), 404)
    expectStatus(await admin.get(`/api/v1/projects/${project._id}`), 200)

    // Ticket loại OTHER vẫn chuyển thủ công APPROVED -> DONE được
    const otherTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'OTHER',
        title: 'Hỗ trợ tư vấn',
      }),
      201
    )
    await approveTicket(admin, otherTicket.data._id)
    const otherDone = expectStatus(
      await admin.patch(`/api/v1/tickets/${otherTicket.data._id}/status`, { status: 'DONE' }),
      200
    )
    assert.equal(otherDone.data.status, 'DONE')
  })

  it('locks PM strictly while letting Admin override approved scope with mandatory reason and internal diff log', async () => {
    const { default: AuditLog } = await import('../../models/AuditLog.js')
    const { project: baseProject } = await createApprovedProject([
      serviceItemOf(service, { duration: 1 }),
    ])
    const item = baseProject.serviceItems[0]

    // 1. Ticket PROJECT_CREATE phí 3tr nhưng thực tế chốt 4tr (luồng thực thi thủ công vẫn áp dụng PM lock + Admin override)
    const createTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Tạo web ghi đè phí',
        payload: {
          projectName: 'Web ghi đè',
          websiteDevFee: 3000000,
          items: [{ packageId: String(service.packages[0]._id), duration: 1 }],
        },
      }),
      201
    )
    await approveTicket(admin, createTicket.data._id)

    const createPayload = {
      customerId: String(customerA._id),
      projectName: 'Web ghi đè',
      leadId: String(pm.user._id),
      websiteDevFee: 4000000,
      serviceItems: [serviceItemOf(service, { duration: 1 })],
      ticketId: createTicket.data._id,
    }

    // PM không có quyền ghi đè (kể cả gửi overrideTicket + overrideReason) -> 403
    expectStatus(
      await pm.post('/api/v1/projects', {
        ...createPayload,
        overrideTicket: true,
        overrideReason: 'PM tự sửa',
      }),
      403
    )
    // PM không gửi overrideTicket -> 400
    expectStatus(await pm.post('/api/v1/projects', createPayload), 400)
    // Admin gửi overrideTicket nhưng thiếu lý do -> 400
    expectStatus(
      await admin.post('/api/v1/projects', {
        ...createPayload,
        overrideTicket: true,
        overrideReason: '   ',
      }),
      400
    )
    // Admin gửi overrideTicket + lý do hợp lệ -> 201, ticket DONE, tạo ghi chú nội bộ và audit log
    const createdProj = expectStatus(
      await admin.post('/api/v1/projects', {
        ...createPayload,
        overrideTicket: true,
        overrideReason: 'Khách chốt nâng phí lên 4 triệu qua điện thoại',
      }),
      201
    )

    const ticketAfter = await Ticket.findById(createTicket.data._id).lean()
    assert.equal(ticketAfter.status, 'DONE')
    const internalMsgs = await TicketMessage.find({
      ticketId: createTicket.data._id,
      isInternalNote: true,
    }).lean()
    assert.equal(internalMsgs.length, 1)
    assert.ok(internalMsgs[0].body.includes('Ghi đè thông tin đã duyệt'))
    assert.ok(internalMsgs[0].body.includes('Khách chốt nâng phí lên 4 triệu qua điện thoại'))

    // Khách hàng KHÔNG nhìn thấy ghi chú nội bộ chênh lệch
    const portalDetail = expectStatus(
      await portalA.get(`/api/v1/portal/tickets/${createTicket.data._id}`),
      200
    ).data
    assert.equal(
      (portalDetail.messages || []).some((m) => m.body.includes('Ghi đè thông tin đã duyệt')),
      false
    )

    const audit = await AuditLog.findOne({
      action: 'PROJECT_CREATE',
      targetId: createdProj.data._id,
      'details.ticketOverride.reason': 'Khách chốt nâng phí lên 4 triệu qua điện thoại',
    }).lean()
    assert.ok(audit)

    // 2. Ngay cả Admin cũng KHÔNG được ghi đè lệch action CANCEL vs UNDO_CANCEL
    const cancelTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_CANCEL',
        projectId: String(baseProject._id),
        title: 'Yêu cầu hủy gói',
        payload: { action: 'CANCEL', items: [{ itemId: String(item._id) }] },
      }),
      201
    )
    await approveTicket(admin, cancelTicket.data._id)
    expectStatus(
      await admin.post(`/api/v1/projects/${baseProject._id}/items/${item._id}/undo-cancel`, {
        ticketId: cancelTicket.data._id,
        overrideTicket: true,
        overrideReason: 'Cố ghi đè action',
      }),
      400
    )
  })

  it('allows PROJECT_CANCEL ticket only when all packages are cancelled or expired, enforces approval & maker-checker, and voids uncollected invoices', async () => {
    const { default: AuditLog } = await import('../../models/AuditLog.js')
    const { project } = await createApprovedProject([
      serviceItemOf(service, { duration: 1 }),
      serviceItemOf(service, { duration: 1 }),
    ])
    const [item1, item2] = project.serviceItems

    // Thiếu projectId -> 400
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CANCEL',
        title: 'Thiếu dự án',
      }),
      400
    )

    // Dự án còn gói đang ACTIVE -> chặn 409 (kể cả khi đã bật cancelAtEnd)
    await Project.updateOne(
      { _id: project._id, 'serviceItems._id': item1._id },
      { $set: { 'serviceItems.$.cancelAtEnd': true } }
    )
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CANCEL',
        projectId: String(project._id),
        title: 'Hủy khi còn gói chạy',
      }),
      409
    )

    // 1 gói CANCELLED, 1 gói EXPIRING_SOON chưa hết hạn -> vẫn chặn 409
    await Project.updateOne(
      { _id: project._id },
      {
        $set: {
          'serviceItems.0.status': 'CANCELLED',
          'serviceItems.1.status': 'EXPIRING_SOON',
          'serviceItems.1.endDate': new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
        },
      }
    )
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CANCEL',
        projectId: String(project._id),
        title: 'Hủy khi gói 2 sắp hết hạn',
      }),
      409
    )

    // Dự án COMPLETED -> chặn 409 kể cả khi các gói đã hết hạn
    await Project.updateOne(
      { _id: project._id },
      {
        $set: {
          status: 'COMPLETED',
          'serviceItems.1.status': 'EXPIRED',
          'serviceItems.1.endDate': new Date(Date.now() - 24 * 60 * 60 * 1000),
        },
      }
    )
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CANCEL',
        projectId: String(project._id),
        title: 'Hủy dự án đã hoàn thành',
      }),
      409
    )

    // Đưa về ACTIVE với item1 CANCELLED, item2 còn ACTIVE nhưng đã quá endDate -> cho phép gửi yêu cầu (201)
    await Project.updateOne(
      { _id: project._id },
      {
        $set: {
          status: 'ACTIVE',
          'serviceItems.0.status': 'CANCELLED',
          'serviceItems.1.status': 'ACTIVE',
          'serviceItems.1.endDate': new Date(Date.now() - 2 * 60 * 60 * 1000),
        },
      }
    )

    const cancelReq = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CANCEL',
        projectId: String(project._id),
        title: 'Yêu cầu hủy dự án Hải Âu',
        description: 'Ngừng kinh doanh mảng này',
        payload: { reason: 'Ngừng kinh doanh mảng này' },
      }),
      201
    ).data
    assert.equal(cancelReq.payload.previousStatus, 'ACTIVE')
    assert.equal(cancelReq.payload.itemCount, 2)

    // Không cho tạo trùng ticket PROJECT_CANCEL đang mở
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CANCEL',
        projectId: String(project._id),
        title: 'Yêu cầu hủy trùng',
      }),
      409
    )

    // PM không có quyền duyệt PROJECT_CANCEL -> 403
    expectStatus(
      await pm.patch(`/api/v1/tickets/${cancelReq._id}/status`, { status: 'APPROVED' }),
      403
    )

    // Không cho chuyển thủ công sang DONE -> 400
    expectStatus(
      await admin.patch(`/api/v1/tickets/${cancelReq._id}/status`, { status: 'DONE' }),
      400
    )

    // Nếu trước lúc duyệt có gói được gia hạn (endDate tương lai) -> chặn duyệt 409
    await Project.updateOne(
      { _id: project._id, 'serviceItems._id': item2._id },
      {
        $set: {
          'serviceItems.$.status': 'ACTIVE',
          'serviceItems.$.endDate': new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      }
    )
    expectStatus(
      await admin.patch(`/api/v1/tickets/${cancelReq._id}/status`, { status: 'APPROVED' }),
      409
    )
    assert.equal((await Project.findById(project._id).lean()).status, 'ACTIVE')

    // Đưa item2 về EXPIRED và tạo thêm 1 hóa đơn deferred chưa thu để kiểm tra tự hủy hóa đơn
    await Project.updateOne(
      { _id: project._id, 'serviceItems._id': item2._id },
      {
        $set: {
          'serviceItems.$.status': 'EXPIRED',
          'serviceItems.$.endDate': new Date(Date.now() - 24 * 60 * 60 * 1000),
        },
      }
    )
    const addTk = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_ADD',
        projectId: String(project._id),
        title: 'Thêm gói chưa thanh toán',
        payload: { items: [{ packageId: String(service.packages[0]._id), duration: 1 }] },
      }),
      201
    ).data
    const approvedAdd = await approveTicket(pm, addTk._id)

    // Admin duyệt PROJECT_CANCEL -> dự án CANCELLED, hóa đơn chưa thu VOID, ticket DONE & ghi audit log
    const approvedCancel = expectStatus(
      await admin.patch(`/api/v1/tickets/${cancelReq._id}/status`, {
        status: 'APPROVED',
        reviewNote: 'Đồng ý hủy dự án',
      }),
      200
    ).data
    assert.equal(approvedCancel.status, 'DONE')
    assert.ok(approvedCancel.usedAt)

    const finalProject = await Project.findById(project._id).lean()
    assert.equal(finalProject.status, 'CANCELLED')
    const voidedInv = await Invoice.findById(approvedAdd.payload.invoiceId).lean()
    assert.equal(voidedInv.paymentStatus, 'VOID')

    const statusAudit = await AuditLog.findOne({
      action: 'PROJECT_STATUS_CHANGE',
      targetId: project._id,
      'details.ticketNumber': cancelReq.ticketNumber,
    }).lean()
    assert.ok(statusAudit)

    // Dự án đã CANCELLED thì không cho tạo yêu cầu hủy mới -> 409
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CANCEL',
        projectId: String(project._id),
        title: 'Hủy lại lần nữa',
      }),
      409
    )

    // Dự án DRAFT (chưa thanh toán) kèm gói PENDING_PAYMENT vẫn được phép yêu cầu hủy và xóa sau khi hủy
    const draftCreateTk = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Tạo dự án nháp để hủy',
        payload: {
          projectName: 'Web Nháp Cần Hủy',
          websiteDevFee: 2000000,
          items: [{ packageId: String(service.packages[0]._id), duration: 1 }],
        },
      }),
      201
    ).data
    await approveTicket(admin, draftCreateTk._id)
    const draftProj = expectStatus(
      await admin.post('/api/v1/projects', {
        customerId: String(customerA._id),
        projectName: 'Web Nháp Cần Hủy',
        leadId: String(pm.user._id),
        websiteDevFee: 2000000,
        serviceItems: [serviceItemOf(service, { duration: 1 })],
        ticketId: draftCreateTk._id,
      }),
      201
    ).data
    assert.equal(draftProj.status, 'DRAFT')
    assert.equal(draftProj.serviceItems[0].status, 'PENDING_PAYMENT')

    // Chưa hủy -> không được xóa (409)
    expectStatus(await admin.delete(`/api/v1/projects/${draftProj._id}`), 409)

    const draftCancelTk = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CANCEL',
        projectId: String(draftProj._id),
        title: 'Không muốn làm nữa',
      }),
      201
    ).data
    const approvedDraftCancel = expectStatus(
      await admin.patch(`/api/v1/tickets/${draftCancelTk._id}/status`, {
        status: 'APPROVED',
        reviewNote: 'Đồng ý hủy dự án nháp',
      }),
      200
    ).data
    assert.equal(approvedDraftCancel.status, 'DONE')

    const cancelledDraft = await Project.findById(draftProj._id).lean()
    assert.equal(cancelledDraft.status, 'CANCELLED')
    assert.equal(cancelledDraft.serviceItems[0].status, 'CANCELLED')
    assert.equal((await Invoice.findOne({ projectId: draftProj._id }).lean()).paymentStatus, 'VOID')

    // Đã hủy -> xóa được (200)
    expectStatus(await admin.delete(`/api/v1/projects/${draftProj._id}`), 200)
  })

  it('hardens deferred billing: never resurrects cancelled-ticket invoices on reopen, blocks DRAFT/overlapping renewals, and logs MISMATCH on SePay conflict', async () => {
    const { default: PaymentTransaction } = await import('../../modules/payment/PaymentTransaction.js')
    const sepayEnvKeys = [
      'SEPAY_ENABLED',
      'SEPAY_API_KEY',
      'SEPAY_BANK_NAME',
      'SEPAY_BANK_BIN',
      'SEPAY_VA_ACCOUNT_NO',
      'SEPAY_ACCOUNT_NAME',
      'SEPAY_MONTHLY_LIMIT',
    ]
    const savedEnv = Object.fromEntries(sepayEnvKeys.map((k) => [k, process.env[k]]))
    process.env.SEPAY_ENABLED = 'true'
    process.env.SEPAY_API_KEY = 'test-cluster1-sepay-key'
    process.env.SEPAY_BANK_NAME = 'BIDV'
    process.env.SEPAY_BANK_BIN = '970418'
    process.env.SEPAY_VA_ACCOUNT_NO = '96247ITVT77'
    process.env.SEPAY_ACCOUNT_NAME = 'NGUYEN VAN A'
    process.env.SEPAY_MONTHLY_LIMIT = '45'

    try {
      // 1. Dự án DRAFT: chặn tạo và duyệt SERVICE_ADD / SERVICE_RENEW
      const createProjTk = expectStatus(
        await portalA.post('/api/v1/portal/tickets', {
          type: 'PROJECT_CREATE',
          title: 'Dự án nháp test chặn',
          payload: {
            projectName: 'Web Nháp',
            websiteDevFee: 1000000,
            items: [{ packageId: String(service.packages[0]._id), duration: 1 }],
          },
        }),
        201
      ).data
      await approveTicket(admin, createProjTk._id)
      const draftProject = expectStatus(
        await admin.post('/api/v1/projects', {
          customerId: String(customerA._id),
          projectName: 'Web Nháp',
          leadId: String(pm.user._id),
          websiteDevFee: 1000000,
          serviceItems: [serviceItemOf(service, { duration: 1 })],
          ticketId: createProjTk._id,
        }),
        201
      ).data
      assert.equal(draftProject.status, 'DRAFT')

      expectStatus(
        await portalA.post('/api/v1/portal/tickets', {
          type: 'SERVICE_ADD',
          projectId: String(draftProject._id),
          title: 'Thêm gói trên dự án nháp',
          payload: { items: [{ packageId: String(service.packages[0]._id), duration: 1 }] },
        }),
        409
      )
      expectStatus(
        await portalA.post('/api/v1/portal/tickets', {
          type: 'SERVICE_RENEW',
          projectId: String(draftProject._id),
          title: 'Gia hạn trên dự án nháp',
          payload: { items: [{ itemId: String(draftProject.serviceItems[0]._id), duration: 1 }] },
        }),
        409
      )

      // Ticket cũ tồn tại sẵn trên dự án DRAFT cũng bị chặn duyệt
      const legacyDraftTicket = await Ticket.create({
        ticketNumber: 'TK-20261230-DRFT01',
        type: 'SERVICE_ADD',
        customerId: customerA._id,
        projectId: draftProject._id,
        title: 'Legacy add trên DRAFT',
        payload: { items: [{ packageId: String(service.packages[0]._id), duration: 1 }] },
        createdByType: 'customer',
        createdByCustomerId: customerA._id,
        status: 'OPEN',
      })
      expectStatus(
        await pm.patch(`/api/v1/tickets/${legacyDraftTicket._id}/status`, { status: 'APPROVED' }),
        409
      )

      // 2. Dự án ACTIVE: chặn gia hạn chồng & không hồi sinh hóa đơn của ticket đã hủy khi mở lại dự án
      const { project } = await createApprovedProject([serviceItemOf(service, { duration: 1 })])
      const item = project.serviceItems[0]

      const firstRenew = expectStatus(
        await portalA.post('/api/v1/portal/tickets', {
          type: 'SERVICE_RENEW',
          projectId: String(project._id),
          title: 'Gia hạn lần 1',
          payload: { items: [{ itemId: String(item._id), duration: 1 }] },
        }),
        201
      ).data
      // Đang OPEN -> chặn tạo ticket gia hạn trùng
      expectStatus(
        await portalA.post('/api/v1/portal/tickets', {
          type: 'SERVICE_RENEW',
          projectId: String(project._id),
          title: 'Gia hạn trùng khi OPEN',
          payload: { items: [{ itemId: String(item._id), duration: 1 }] },
        }),
        409
      )
      const approvedFirst = await approveTicket(pm, firstRenew._id)
      // Đang có hóa đơn chờ thanh toán -> vẫn chặn tạo ticket gia hạn trùng
      expectStatus(
        await portalA.post('/api/v1/portal/tickets', {
          type: 'SERVICE_RENEW',
          projectId: String(project._id),
          title: 'Gia hạn trùng khi chờ thu',
          payload: { items: [{ itemId: String(item._id), duration: 1 }] },
        }),
        409
      )
      // Ticket legacy OPEN khác cũng bị chặn duyệt khi gói đang có hóa đơn gia hạn chờ thu
      const legacyRenewTk = await Ticket.create({
        ticketNumber: 'TK-20261230-DUPREN',
        type: 'SERVICE_RENEW',
        customerId: customerA._id,
        projectId: project._id,
        title: 'Legacy renew trùng',
        payload: { items: [{ itemId: item._id, packageName: item.packageName, duration: 1 }] },
        createdByType: 'customer',
        createdByCustomerId: customerA._id,
        status: 'OPEN',
      })
      expectStatus(
        await pm.patch(`/api/v1/tickets/${legacyRenewTk._id}/status`, { status: 'APPROVED' }),
        409
      )
      await Ticket.deleteOne({ _id: legacyRenewTk._id })

      // Hủy ticket firstRenew -> hóa đơn VOID vĩnh viễn (statusBeforeVoid = null, pendingAction = null)
      expectStatus(
        await pm.patch(`/api/v1/tickets/${firstRenew._id}/status`, {
          status: 'CANCELLED',
          reason: 'Khách đổi ý',
        }),
        200
      )
      const cancelledTkInv = await Invoice.findById(approvedFirst.payload.invoiceId).lean()
      assert.equal(cancelledTkInv.paymentStatus, 'VOID')
      assert.equal(cancelledTkInv.voidedPermanently, true)
      assert.equal(cancelledTkInv.statusBeforeVoid, null)
      assert.equal(cancelledTkInv.pendingAction, null)

      // Sau khi hủy xong, được phép tạo ticket gia hạn mới
      const secondRenew = expectStatus(
        await portalA.post('/api/v1/portal/tickets', {
          type: 'SERVICE_RENEW',
          projectId: String(project._id),
          title: 'Gia hạn lần 2',
          payload: { items: [{ itemId: String(item._id), duration: 2 }] },
        }),
        201
      ).data
      const approvedSecond = await approveTicket(pm, secondRenew._id)

      // Hủy dự án rồi mở lại -> CẢ hóa đơn đã hủy ticket (firstRenew) lẫn hóa đơn deferred chờ thanh toán (secondRenew)
      // đều VOID vĩnh viễn và ticket liên kết bị CANCELLED để không khôi phục nhầm hóa đơn cũ
      expectStatus(
        await admin.patch(`/api/v1/projects/${project._id}/status`, {
          status: 'CANCELLED',
          reason: 'Tạm dừng hợp đồng',
        }),
        200
      )
      expectStatus(
        await admin.patch(`/api/v1/projects/${project._id}/status`, {
          status: 'ACTIVE',
          reason: 'Khách quay lại',
        }),
        200
      )
      assert.equal((await Invoice.findById(approvedFirst.payload.invoiceId).lean()).paymentStatus, 'VOID')
      assert.equal((await Invoice.findById(approvedSecond.payload.invoiceId).lean()).paymentStatus, 'VOID')
      assert.equal((await Ticket.findById(secondRenew._id).lean()).status, 'CANCELLED')

      // 3. SePay webhook khi gói đích bị CANCELLED sau lúc xuất hóa đơn mới (chưa VOID) -> lưu MISMATCH, không PAID, không rollback mất dấu
      const thirdRenew = expectStatus(
        await portalA.post('/api/v1/portal/tickets', {
          type: 'SERVICE_RENEW',
          projectId: String(project._id),
          title: 'Gia hạn lần 3',
          payload: { items: [{ itemId: String(item._id), duration: 2 }] },
        }),
        201
      ).data
      const approvedThird = await approveTicket(pm, thirdRenew._id)
      const secondInv = await Invoice.findById(approvedThird.payload.invoiceId).lean()
      const intentRes = expectStatus(
        await portalA.post(`/api/v1/portal/invoices/${secondInv._id}/payment-intent`),
        200
      ).data
      await Project.updateOne(
        { _id: project._id, 'serviceItems._id': item._id },
        { $set: { 'serviceItems.$.status': 'CANCELLED' } }
      )
      const hookRes = expectStatus(
        await api()
          .post('/api/v1/payments/sepay/webhook')
          .set('Authorization', 'Apikey test-cluster1-sepay-key')
          .send({
            id: 889911,
            gateway: 'BIDV',
            transactionDate: '2026-12-30 15:00:00',
            accountNumber: '7660296971',
            subAccount: '96247ITVT77',
            transferType: 'in',
            transferAmount: secondInv.total,
            referenceCode: 'CONFLICT-RENEW',
            content: `TT ${intentRes.paymentCode}`,
          }),
        200
      ).data
      assert.equal(hookRes.status, 'MISMATCH')
      const savedTx = await PaymentTransaction.findOne({ providerTxId: '889911' }).lean()
      assert.ok(savedTx)
      assert.equal(savedTx.status, 'MISMATCH')
      assert.equal(savedTx.invoiceNumber, secondInv.invoiceNumber)
      const invAfterConflict = await Invoice.findById(secondInv._id).lean()
      assert.equal(invAfterConflict.paymentStatus, 'UNPAID')
      assert.equal(invAfterConflict.appliedAt, null)
      assert.equal((await Project.findById(project._id).lean()).serviceItems[0].renewals.length, 0)
    } finally {
      for (const key of sepayEnvKeys) {
        if (savedEnv[key] === undefined) delete process.env[key]
        else process.env[key] = savedEnv[key]
      }
    }
  })

  it('Cluster B: locks discount on PROJECT_CREATE (H9), blocks sales cancelling APPROVED ticket (H10), supersedes PENDING intents, and locks Project.__v in approveDeferredServiceTicket (H8)', async () => {
    const { default: PaymentIntent } = await import('../../modules/payment/PaymentIntent.js')
    const sales = await loginAs('sales')
    const { default: Customer } = await import('../../models/Customer.js')
    await Customer.updateOne(
      { _id: customerA._id },
      { $addToSet: { supportStaffIds: sales.user._id } }
    )

    // H9: PROJECT_CREATE không có discount -> mặc định khóa discount = 0 đối với PM
    const createTk = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Tạo web mới kiểm tra discount',
        payload: {
          projectName: 'no-free-discount.vn',
          websiteDevFee: 10_000_000,
          items: [{ packageId: String(service.packages[0]._id), duration: 1 }],
        },
      }),
      201
    ).data
    assert.equal(createTk.payload.discount, 0)
    await approveTicket(admin, createTk._id)

    expectStatus(
      await pm.post('/api/v1/projects', {
        projectName: 'no-free-discount.vn',
        customerId: String(customerA._id),
        leadId: String(pm.user._id),
        websiteDevFee: 10_000_000,
        discount: 5_000_000,
        ticketId: createTk._id,
        serviceItems: [serviceItemOf(service)],
      }),
      400
    )

    // H8 + H10: duyệt SERVICE_RENEW tăng Project.__v, sales không hủy được ticket APPROVED, pm hủy thì VOID + SUPERSEDED intent
    const { project } = await createApprovedProject()
    const item = project.serviceItems[0]
    const versionBefore = (await Project.findById(project._id).lean()).__v
    const renewTk = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_RENEW',
        projectId: String(project._id),
        title: 'Gia hạn kiểm tra H8/H10',
        payload: { items: [{ itemId: String(item._id), duration: 1 }] },
      }),
      201
    ).data
    const approvedRenew = await approveTicket(pm, renewTk._id)
    const versionAfter = (await Project.findById(project._id).lean()).__v
    assert.ok(versionAfter > versionBefore)

    const linkedInv = await Invoice.findById(approvedRenew.payload.invoiceId).lean()
    await PaymentIntent.create({
      invoiceId: linkedInv._id,
      customerId: customerA._id,
      paymentCode: 'ITVTH10TEST',
      paymentKind: 'INVOICE',
      expectedAmount: linkedInv.total,
      status: 'PENDING',
    })

    // Sales chỉ có ticket.manage -> bị chặn hủy ticket đã APPROVED
    expectStatus(
      await sales.patch(`/api/v1/tickets/${renewTk._id}/status`, {
        status: 'CANCELLED',
        reason: 'Sales tự hủy',
      }),
      403
    )
    assert.equal((await Invoice.findById(linkedInv._id).lean()).paymentStatus, 'UNPAID')

    // PM (người có quyền duyệt) hủy -> hóa đơn VOID vĩnh viễn + PaymentIntent PENDING chuyển SUPERSEDED
    expectStatus(
      await pm.patch(`/api/v1/tickets/${renewTk._id}/status`, {
        status: 'CANCELLED',
        reason: 'PM xác nhận khách hủy gia hạn',
      }),
      200
    )
    const invVoided = await Invoice.findById(linkedInv._id).lean()
    assert.equal(invVoided.paymentStatus, 'VOID')
    assert.equal(invVoided.voidedPermanently, true)
    assert.equal(
      (await PaymentIntent.findOne({ paymentCode: 'ITVTH10TEST' }).lean()).status,
      'SUPERSEDED'
    )
  })

  it('renews BOTH package A and package B together when customer selects both in a single SERVICE_RENEW ticket', async () => {
    const vendor2 = await createVendor()
    const serviceB = await createService({
      name: 'Email Doanh Nghiệp',
      code: 'EMAIL',
      packages: [
        {
          vendorId: vendor2._id,
          packageName: 'Business 5',
          costPrice: 100000,
          sellingPrice: 200000,
          vatRate: 10,
          unitPeriod: 'MONTH',
        },
      ],
    })
    const { project } = await createApprovedProject([
      serviceItemOf(service, 1),
      serviceItemOf(serviceB, 1),
    ])
    const [itemA, itemB] = project.serviceItems
    const endABefore = new Date(itemA.endDate).getTime()
    const endBBefore = new Date(itemB.endDate).getTime()

    const renewTk = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_RENEW',
        projectId: String(project._id),
        title: 'Gia hạn cả gói A và B',
        payload: {
          items: [
            { itemId: String(itemA._id), duration: 1 },
            { itemId: String(itemB._id), duration: 2 },
          ],
        },
      }),
      201
    ).data
    assert.equal(renewTk.payload.items.length, 2)

    const approved = await approveTicket(pm, renewTk._id)
    const inv = await Invoice.findById(approved.payload.invoiceId).lean()
    assert.equal(inv.items.length, 2)
    assert.equal(inv.pendingAction.items.length, 2)

    const payTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'INVOICE_PAYMENT',
        title: `Thanh toán ${inv.invoiceNumber}`,
        payload: {
          invoiceId: String(inv._id),
          paymentMethod: 'BANK_TRANSFER',
          amount: inv.total,
          transactionRef: 'FT-MULTI-RENEW-AB',
        },
      }),
      201
    ).data
    expectStatus(
      await admin.patch(`/api/v1/tickets/${payTicket._id}/status`, {
        status: 'APPROVED',
        reviewNote: 'Đã nhận đủ tiền cho cả 2 gói',
      }),
      200
    )

    const freshProject = await Project.findById(project._id).lean()
    const freshA = freshProject.serviceItems.find((i) => String(i._id) === String(itemA._id))
    const freshB = freshProject.serviceItems.find((i) => String(i._id) === String(itemB._id))
    assert.equal(freshA.renewals.length, 1)
    assert.equal(freshB.renewals.length, 1)
    assert.equal(freshA.renewals[0].duration, 1)
    assert.equal(freshB.renewals[0].duration, 2)
    assert.ok(new Date(freshA.endDate).getTime() > endABefore)
    assert.ok(new Date(freshB.endDate).getTime() > endBBefore)
    assert.equal(await FinancialEvent.countDocuments({ invoiceId: inv._id }), 2)
    assert.equal((await Ticket.findById(renewTk._id).lean()).status, 'DONE')
  })
})
