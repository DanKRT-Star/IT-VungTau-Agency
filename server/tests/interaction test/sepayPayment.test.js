import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'

import AuditLog from '../../models/AuditLog.js'
import Customer from '../../models/Customer.js'
import Invoice from '../../models/Invoice.js'
import InvoiceAdjustment from '../../models/InvoiceAdjustment.js'
import InvoiceSettlement from '../../models/InvoiceSettlement.js'
import Project from '../../models/Project.js'
import Notification from '../../modules/notification/Notification.js'
import PaymentIntent from '../../modules/payment/PaymentIntent.js'
import PaymentTransaction from '../../modules/payment/PaymentTransaction.js'
import { buildVietQrPayload, crc16Ccitt } from '../../modules/payment/vietqr.js'
import { getVnMonthKey } from '../../modules/payment/paymentConfig.js'
import Ticket from '../../modules/ticket/Ticket.js'
import {
  useTestDB,
  api,
  loginAs,
  createCustomer,
  expectStatus,
} from '../setup/apiHelpers.js'

const PORTAL_PASSWORD = 'PortalPassword123!'
const TEST_SEPAY_KEY = 'test-sepay-api-key-0123456789abcdef'

const ENV_KEYS = [
  'SEPAY_ENABLED',
  'SEPAY_API_KEY',
  'SEPAY_BANK_NAME',
  'SEPAY_BANK_BIN',
  'SEPAY_VA_ACCOUNT_NO',
  'SEPAY_ACCOUNT_NAME',
  'SEPAY_MONTHLY_LIMIT',
  'STATIC_BANK_NAME',
  'STATIC_BANK_ACCOUNT_NO',
  'STATIC_BANK_ACCOUNT_NAME',
]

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
  }
}

const createProjectAndInvoice = async ({
  customer,
  leadId,
  projectName = 'sepay-demo.vn',
  projectStatus = 'DRAFT',
  invoiceNumber,
  paymentStatus = 'DRAFT',
  total = 2_000_000,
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

const postSePayWebhook = (body, key = TEST_SEPAY_KEY) => {
  const req = api().post('/api/v1/payments/sepay/webhook').send(body)
  if (key !== null) req.set('Authorization', `Apikey ${key}`)
  return req
}

describe('VietQR & SePay Automatic Payment Flow', () => {
  useTestDB()

  let savedEnv = {}
  let admin, pmA, dev, customerA, customerB, portalA

  beforeEach(async () => {
    savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]))
    process.env.SEPAY_ENABLED = 'true'
    process.env.SEPAY_API_KEY = TEST_SEPAY_KEY
    process.env.SEPAY_BANK_NAME = 'BIDV'
    process.env.SEPAY_BANK_BIN = '970418'
    process.env.SEPAY_VA_ACCOUNT_NO = '96247ITVT01'
    process.env.SEPAY_ACCOUNT_NAME = 'NGUYEN VAN A'
    process.env.SEPAY_MONTHLY_LIMIT = '45'
    process.env.STATIC_BANK_NAME = 'Vietcombank'
    process.env.STATIC_BANK_ACCOUNT_NO = '0123456789'
    process.env.STATIC_BANK_ACCOUNT_NAME = 'NGUYEN VAN A'

    admin = await loginAs('admin')
    pmA = await loginAs('pm')
    dev = await loginAs('dev')

    customerA = await createCustomer({
      fullName: 'Khách SePay A',
      phone: '0908000111',
      email: 'sepaya@example.com',
      cccd: '079099008111',
      supportStaffIds: [pmA.user._id],
    })
    customerB = await createCustomer({
      fullName: 'Khách SePay B',
      phone: '0908000222',
      email: 'sepayb@example.com',
      cccd: '079099008222',
      supportStaffIds: [pmA.user._id],
    })
    portalA = await portalLoginAs(admin, customerA, 'sepaya')
  })

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) delete process.env[key]
      else process.env[key] = savedEnv[key]
    }
  })

  it('builds valid EMVCo VietQR payload with matching CRC-16', () => {
    const qr = buildVietQrPayload({
      bankBin: '970418',
      accountNo: '96247ITVT01',
      amount: 1500000,
      memo: 'ITVT1A2B3C4D5E',
    })
    assert.ok(qr.startsWith('000201010212'))
    assert.ok(qr.includes('970418'))
    assert.ok(qr.includes('96247ITVT01'))
    assert.ok(qr.includes('54071500000'))
    assert.ok(qr.includes('5802VN'))
    assert.ok(qr.includes('ITVT1A2B3C4D5E'))
    assert.equal(qr.slice(-4), crc16Ccitt(qr.slice(0, -4)))
  })

  it('creates/reuses payment intents, verifies API key, auto-confirms DRAFT invoice + activates project + closes ticket idempotently', async () => {
    const { project, invoice } = await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      projectName: 'auto-pay.vn',
      projectStatus: 'DRAFT',
      invoiceNumber: 'INV-SP-001',
      paymentStatus: 'DRAFT',
      total: 2_500_000,
    })
    const { invoice: invOther } = await createProjectAndInvoice({
      customer: customerB,
      leadId: pmA.user._id,
      invoiceNumber: 'INV-SP-OTHER',
      paymentStatus: 'UNPAID',
    })

    // Không thể tạo payment intent cho hóa đơn của khách khác
    expectStatus(await portalA.post(`/api/v1/portal/invoices/${invOther._id}/payment-intent`), 404)

    // Tạo và tái sử dụng cùng mã thanh toán khi gọi lại
    const intent1 = expectStatus(
      await portalA.post(`/api/v1/portal/invoices/${invoice._id}/payment-intent`),
      200
    ).data
    const intent2 = expectStatus(
      await portalA.post(`/api/v1/portal/invoices/${invoice._id}/payment-intent`),
      200
    ).data
    assert.equal(intent1.paymentCode, intent2.paymentCode)
    assert.equal(intent1.accountNo, '96247ITVT01')
    assert.equal(intent1.expectedAmount, 2_500_000)

    // Tạo sẵn 1 ticket INVOICE_PAYMENT đang chờ -> webhook khớp sẽ tự đóng DONE
    const pendingTk = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'INVOICE_PAYMENT',
        title: 'Chờ kiểm tra INV-SP-001',
        payload: {
          invoiceId: String(invoice._id),
          paymentMethod: 'CASH',
          amount: 2_500_000,
        },
      }),
      201
    ).data

    // Chặn webhook thiếu hoặc sai API key
    expectStatus(await postSePayWebhook({ id: 101 }, null), 401)
    expectStatus(await postSePayWebhook({ id: 101 }, 'wrong-key'), 401)

    // Bỏ qua giao dịch tiền ra
    const outRes = expectStatus(
      await postSePayWebhook({ id: 102, transferType: 'out', transferAmount: 100_000 }),
      200
    ).data
    assert.equal(outRes.status, 'IGNORED')

    // Webhook khớp đúng mã + đủ tiền
    const nowVnStr = '2026-12-29 19:00:00'
    const hookPayload = {
      id: 92704,
      gateway: 'BIDV',
      transactionDate: nowVnStr,
      accountNumber: '7660296971',
      subAccount: '96247ITVT01',
      transferType: 'in',
      transferAmount: 2_500_000,
      referenceCode: 'MBVCB.123456',
      content: `Chuyen khoan ${intent1.paymentCode} cam on`,
    }
    const okRes = expectStatus(await postSePayWebhook(hookPayload), 200).data
    assert.equal(okRes.status, 'MATCHED')
    assert.equal(okRes.duplicate, false)

    // SePay gửi lại cùng id -> idempotent, không tạo bản ghi trùng
    const dupRes = expectStatus(await postSePayWebhook(hookPayload), 200).data
    assert.equal(dupRes.duplicate, true)
    assert.equal(await PaymentTransaction.countDocuments({ providerTxId: '92704' }), 1)

    const updatedInv = await Invoice.findById(invoice._id).lean()
    assert.equal(updatedInv.paymentStatus, 'PAID')
    const updatedProj = await Project.findById(project._id).lean()
    assert.equal(updatedProj.status, 'ACTIVE')
    const updatedIntent = await PaymentIntent.findOne({ paymentCode: intent1.paymentCode }).lean()
    assert.equal(updatedIntent.status, 'PAID')
    const updatedTicket = await Ticket.findById(pendingTk._id).lean()
    assert.equal(updatedTicket.status, 'DONE')

    const logs = await AuditLog.find({ targetId: invoice._id, action: 'INVOICE_PAYMENT_STATUS_UPDATE' }).lean()
    assert.equal(logs.length, 1)
    const custNotifs = await Notification.find({
      recipientType: 'customer',
      recipientId: customerA._id,
      type: 'INVOICE_PAID',
    }).lean()
    assert.equal(custNotifs.length, 1)
  })

  it('records MISMATCH/UNMATCHED, enforces monthly limit auto-cutoff, handles BALANCE payment, and guards internal tx APIs', async () => {
    const { project, invoice } = await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      projectStatus: 'ACTIVE',
      invoiceNumber: 'INV-SP-BAL',
      paymentStatus: 'PAID',
      total: 3_000_000,
    })
    await InvoiceAdjustment.create({
      adjustmentNumber: 'ADJ-SP-01',
      invoiceId: invoice._id,
      invoiceNumber: invoice.invoiceNumber,
      projectId: project._id,
      projectName: project.projectName,
      leadId: pmA.user._id,
      customerId: customerA._id,
      reason: 'Nâng gói',
      before: { subtotal: 3_000_000, discountAmount: 0, vatAmount: 0, total: 3_000_000 },
      after: { subtotal: 3_500_000, discountAmount: 0, vatAmount: 0, total: 3_500_000 },
      delta: { subtotal: 500_000, discountAmount: 0, vatAmount: 0, total: 500_000 },
    })

    // Đặt ngưỡng tháng = 2 giao dịch để kiểm tra tự ngắt sang QR tĩnh
    process.env.SEPAY_MONTHLY_LIMIT = '2'
    const currentMonth = getVnMonthKey(new Date())

    const balIntent = expectStatus(
      await portalA.post(`/api/v1/portal/invoices/${invoice._id}/payment-intent`),
      200
    ).data
    assert.equal(balIntent.paymentKind, 'BALANCE')
    assert.equal(balIntent.expectedAmount, 500_000)

    // GD 1: lệch số tiền -> MISMATCH, chưa tạo settlement
    const mismatchRes = expectStatus(
      await postSePayWebhook({
        id: 201,
        transferType: 'in',
        transferAmount: 400_000,
        content: balIntent.paymentCode,
      }),
      200
    ).data
    assert.equal(mismatchRes.status, 'MISMATCH')
    assert.equal(await InvoiceSettlement.countDocuments({ invoiceId: invoice._id }), 0)

    // GD 2: khớp đủ 500.000 -> MATCHED, tạo settlement, đồng thời chạm ngưỡng 2/2
    const matchedRes = expectStatus(
      await postSePayWebhook({
        id: 202,
        transferType: 'in',
        transferAmount: 500_000,
        content: `Thanh toan ${balIntent.paymentCode}`,
      }),
      200
    ).data
    assert.equal(matchedRes.status, 'MATCHED')
    assert.equal(await InvoiceSettlement.countDocuments({ invoiceId: invoice._id }), 1)

    const limitNotifs = await Notification.find({
      recipientType: 'user',
      recipientId: admin.user._id,
      type: 'PAYMENT_LIMIT',
    }).lean()
    assert.equal(limitNotifs.length, 1)

    // Đạt ngưỡng 2/2 -> autoQrEnabled=false và tạo intent mới bị 409
    const cfg = expectStatus(await portalA.get('/api/v1/portal/invoices/payment-config'), 200).data
    assert.equal(cfg.autoQrEnabled, false)
    assert.equal(cfg.monthlyUsed, 2)
    assert.equal(cfg.staticBank.bankName, 'Vietcombank')

    const { invoice: nextInv } = await createProjectAndInvoice({
      customer: customerA,
      leadId: pmA.user._id,
      invoiceNumber: 'INV-SP-OVER',
      paymentStatus: 'UNPAID',
      total: 1_000_000,
    })
    expectStatus(await portalA.post(`/api/v1/portal/invoices/${nextInv._id}/payment-intent`), 409)

    // Phân quyền API nội bộ
    expectStatus(await dev.get('/api/v1/payments/status'), 403)
    expectStatus(await pmA.get('/api/v1/payments/transactions'), 403)

    const txList = expectStatus(
      await admin.get(`/api/v1/payments/transactions?monthKey=${currentMonth}`),
      200
    ).data
    assert.equal(txList.length, 2)
    assert.equal('rawPayload' in txList[0], false)

    const mismatchTx = txList.find((tx) => tx.providerTxId === '201')
    assert.ok(mismatchTx)
    expectStatus(
      await pmA.patch(`/api/v1/payments/transactions/${mismatchTx._id}/resolve`, {
        note: 'PM không được phép',
      }),
      403
    )
    const resolved = expectStatus(
      await admin.patch(`/api/v1/payments/transactions/${mismatchTx._id}/resolve`, {
        note: 'Khách đã chuyển bù 100k',
      }),
      200
    ).data
    assert.equal(resolved.resolveNote, 'Khách đã chuyển bù 100k')
  })
})
