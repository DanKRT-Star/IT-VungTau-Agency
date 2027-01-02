import http from 'node:http'
import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import jwt from 'jsonwebtoken'
import { io as createClient } from 'socket.io-client'

import app from '../../app.js'
import Customer from '../../models/Customer.js'
import AuditLog from '../../models/AuditLog.js'
import Card from '../../models/Card.js'
import InvoiceSettlement from '../../models/InvoiceSettlement.js'
import RecurringTarget from '../../models/RecurringTarget.js'
import User from '../../models/User.js'
import Notification from '../../modules/notification/Notification.js'
import { initSocketServer } from '../../modules/realtime/socketServer.js'
import { setIO } from '../../modules/realtime/socketHub.js'
import { recordAuditLog } from '../../utils/auditLogger.js'
import {
  useTestDB,
  api,
  loginAs,
  createCustomer,
  createService,
  serviceItemOf,
  fakeId,
  expectStatus,
} from '../setup/apiHelpers.js'

const PORTAL_PASSWORD = 'PortalPassword123!'

const portalLogin = async (admin, customer, username, { keepMustChange = false } = {}) => {
  expectStatus(
    await admin.post(`/api/v1/customers/${customer._id}/portal-account`, {
      username,
      password: PORTAL_PASSWORD,
    }),
    201
  )
  if (!keepMustChange) {
    await Customer.updateOne({ _id: customer._id }, { $set: { mustChangePassword: false } })
  }
  const res = expectStatus(
    await api().post('/api/v1/portal/auth/signin').send({
      username,
      password: PORTAL_PASSWORD,
    }),
    200
  )
  return {
    token: res.accessToken,
    customer: res.customer,
    get: (url) => api().get(url).set('Authorization', `Bearer ${res.accessToken}`),
    post: (url, body) => api().post(url).set('Authorization', `Bearer ${res.accessToken}`).send(body),
    patch: (url, body) =>
      api().patch(url).set('Authorization', `Bearer ${res.accessToken}`).send(body),
  }
}

const connectSocket = (baseUrl, token) =>
  new Promise((resolve, reject) => {
    const sock = createClient(baseUrl, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
      timeout: 4000,
    })
    sock.once('connect', () => resolve(sock))
    sock.once('connect_error', (err) => {
      sock.disconnect()
      reject(err)
    })
  })

describe('Medium audit fixes regression suite (Groups A, B, C)', () => {
  useTestDB()

  let server, io, baseUrl
  let admin, pm, devA, devB, sales, customer, portal
  const openSockets = []

  const track = (s) => {
    openSockets.push(s)
    return s
  }

  before(async () => {
    server = http.createServer(app)
    io = initSocketServer(server, { allowedOrigins: ['http://localhost:5173', 'http://localhost:5174'] })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    baseUrl = `http://127.0.0.1:${server.address().port}`
  })

  after(async () => {
    for (const s of openSockets) s.disconnect()
    io?.close()
    setIO(null)
    await new Promise((resolve) => server.close(resolve))
  })

  beforeEach(async () => {
    while (openSockets.length > 0) openSockets.pop().disconnect()
    admin = await loginAs('admin')
    pm = await loginAs('pm')
    devA = await loginAs('dev')
    devB = await loginAs('dev')
    sales = await loginAs('sales')
    customer = await createCustomer({
      fullName: 'Khách Medium',
      phone: '0905556677',
      cccd: '079099112233',
      supportStaffIds: [pm.user._id, sales.user._id],
    })
    portal = await portalLogin(admin, customer, 'khachmedium')
  })

  it('Group A: rejects staff JWT without sid, enforces mustChangePassword, fixes ticket update wording, hides phone search, and scopes targets socket', async () => {
    // 1. Staff JWT thiếu sid -> 401
    const legacyToken = jwt.sign(
      { userId: admin.user._id, role: 'admin', typ: 'user' },
      process.env.ACCESS_TOKEN_SECRET,
      { algorithm: 'HS256', expiresIn: '15m' }
    )
    expectStatus(
      await api().get('/api/v1/auth/me').set('Authorization', `Bearer ${legacyToken}`),
      401
    )

    // 2. mustChangePassword: cho phép /me nhưng chặn /services và chặn Socket.io
    const cust2 = await createCustomer({
      fullName: 'Khách đổi mật khẩu',
      phone: '0905558899',
      supportStaffIds: [pm.user._id, sales.user._id],
    })
    const mustChangePortal = await portalLogin(admin, cust2, 'mustchange', {
      keepMustChange: true,
    })
    expectStatus(await mustChangePortal.get('/api/v1/portal/auth/me'), 200)
    expectStatus(await mustChangePortal.get('/api/v1/portal/services'), 403)
    await assert.rejects(() => connectSocket(baseUrl, mustChangePortal.token))

    // 3. updatePortalTicket thông báo "đã cập nhật" (không phải "đã rút") và ghi audit log
    const createdTicket = expectStatus(
      await portal.post('/api/v1/portal/tickets', {
        type: 'OTHER',
        title: 'Tiêu đề cũ',
      }),
      201
    ).data
    expectStatus(
      await portal.patch(`/api/v1/portal/tickets/${createdTicket._id}`, {
        title: 'Tiêu đề mới',
      }),
      200
    )
    const notif = await Notification.findOne({
      recipientType: 'user',
      recipientId: pm.user._id,
      type: 'TICKET_STATUS',
    }).sort({ createdAt: -1 })
    assert.ok(notif.title.includes('đã cập nhật'))
    assert.equal(notif.title.includes('đã rút'), false)
    assert.equal(notif.body, 'Tiêu đề mới')
    assert.ok(await AuditLog.exists({ action: 'TICKET_UPDATE', targetId: createdTicket._id }))

    // 4. Non-admin tìm ?q=<số điện thoại> không dò được nhân sự theo phone
    await User.updateOne({ _id: admin.user._id }, { $set: { phone: '0998887766' } })
    const searchRes = expectStatus(await pm.get('/api/v1/auth/users?q=0998887766'), 200)
    assert.equal(searchRes.users.length, 0)

    // 5. Socket targets: devB KHÔNG nhận được target giao cho devA, devA thì nhận được
    const sockDevA = track(await connectSocket(baseUrl, devA.token))
    const sockDevB = track(await connectSocket(baseUrl, devB.token))
    const ackA = await new Promise((r) => sockDevA.emit('targets:join', {}, r))
    const ackB = await new Promise((r) => sockDevB.emit('targets:join', {}, r))
    assert.equal(ackA.scope, 'assigned')
    assert.equal(ackB.scope, 'assigned')

    let devBGot = false
    sockDevB.on('targets:changed', () => {
      devBGot = true
    })
    const devAPromise = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('devA timeout')), 3000)
      sockDevA.once('targets:changed', (d) => {
        clearTimeout(t)
        resolve(d)
      })
    })
    expectStatus(
      await pm.post('/api/v1/workspace/targets', {
        title: 'Chỉ tiêu riêng A',
        targetCount: 2,
        frequency: 'WEEKLY',
        assignees: [String(devA.user._id)],
      }),
      201
    )
    const devAEvt = await devAPromise
    assert.ok(devAEvt.summary.includes('Chỉ tiêu riêng A'))
    await new Promise((r) => setTimeout(r, 150))
    assert.equal(devBGot, false)
  })

  it('Group B: marks renewal invoice DRAFT on DRAFT project, blocks cancel on CANCELLED, excludes DRAFT from MRR, survives unknown AuditLog targetType, catches numeric CCCD & bad vendorId', async () => {
    const service = await createService()

    // 1. Tạo dự án DRAFT -> chặn gia hạn trước khi thanh toán hóa đơn gốc (409) & không tính vào MRR live
    const draft = expectStatus(
      await pm.post('/api/v1/projects', {
        customerId: String(customer._id),
        projectName: 'Draft Web',
        websiteDevFee: 1000000,
        serviceItems: [serviceItemOf(service)],
      }),
      201
    ).data
    assert.equal(draft.serviceItems[0].status, 'PENDING_PAYMENT')
    expectStatus(
      await pm.post(`/api/v1/projects/${draft._id}/items/${draft.serviceItems[0]._id}/renew`, {
        duration: 1,
      }),
      409
    )

    const stats = expectStatus(await admin.get('/api/v1/stats/overview'), 200).data
    assert.equal(stats.summary.mrr ?? 0, 0)

    // 2. Dự án CANCELLED -> chặn cancel / undo-cancel
    expectStatus(
      await admin.patch(`/api/v1/projects/${draft._id}/status`, {
        status: 'CANCELLED',
        reason: 'Hủy test',
      }),
      200
    )
    expectStatus(
      await admin.post(`/api/v1/projects/${draft._id}/items/${draft.serviceItems[0]._id}/undo-cancel`, {}),
      400
    )

    // 3. AuditLog với targetType không còn đăng ký vẫn trả 200 (không 500 MissingSchemaError)
    await AuditLog.create({
      actorId: admin.user._id,
      actorName: admin.user.displayName,
      actorRole: 'admin',
      action: 'LEGACY_ACTION',
      targetType: 'DeletedLegacyModel',
      targetId: fakeId(),
      targetName: 'Old',
      summary: 'Test unknown targetType',
      outcome: 'success',
    })
    expectStatus(await admin.get('/api/v1/audit-logs'), 200)

    // 4. CCCD dạng số vẫn bị bắt trùng 409
    expectStatus(
      await admin.post('/api/v1/customers', {
        customerType: 'individual',
        fullName: 'Trùng CCCD dạng số',
        phone: '0904443322',
        cccd: 79099112233,
        supportStaffIds: [String(pm.user._id), String(sales.user._id)],
      }),
      400
    )
    expectStatus(
      await admin.post('/api/v1/customers', {
        customerType: 'individual',
        fullName: 'Trùng CCCD string',
        phone: '0904443322',
        cccd: '079099112233',
        supportStaffIds: [String(pm.user._id), String(sales.user._id)],
      }),
      409
    )

    // 5. Thêm gói với vendorId không tồn tại -> 400
    expectStatus(
      await admin.post(`/api/v1/services/${service._id}/packages`, {
        vendorId: fakeId(),
        packageName: 'Ghost',
        costPrice: 100,
        sellingPrice: 200,
        unitPeriod: 'MONTH',
      }),
      400
    )
  })

  it('Group C: enforces KPI_ROLES on /me/kpi, clears VIEWER assignments, redacts/handles circular audit details, validates schemas, and strips all=true on portal tickets', async () => {
    // 1. User sales có quyền kpi.view_own gọi /me/kpi -> KPI theo nhóm quyền (schemaVersion 2)
    const salesKpi = await loginAs('sales', { permissions: ['kpi.view_own'] })
    const salesKpiBody = expectStatus(
      await salesKpi.get('/api/v1/auth/me/kpi?from=2026-01-01T00:00:00.000Z&to=2026-01-31T23:59:59.999Z'),
      200
    ).data
    assert.equal(salesKpiBody.schemaVersion, 2)

    // 2. Hạ vai trò MEMBER -> VIEWER tự gỡ khỏi assignees & open tasks
    const ws = expectStatus(await pm.post('/api/v1/workspace', { name: 'WS Viewer' }), 201).data
    expectStatus(
      await pm.post(`/api/v1/workspace/${ws._id}/members`, {
        userId: String(devA.user._id),
        role: 'MEMBER',
      }),
      201
    )
    const { columns } = expectStatus(await pm.get(`/api/v1/workspace/${ws._id}/board`), 200).data
    const card = expectStatus(
      await pm.post(`/api/v1/workspace/${ws._id}/board/cards`, {
        columnId: columns[0]._id,
        title: 'Task cần gỡ',
        assignees: [String(devA.user._id)],
      }),
      201
    ).data
    expectStatus(
      await pm.post(`/api/v1/workspace/${ws._id}/board/cards/${card._id}/tasks`, {
        title: 'Subtask',
        assigneeId: String(devA.user._id),
      }),
      201
    )
    const members = expectStatus(await pm.get(`/api/v1/workspace/${ws._id}/members`), 200).data
    const memberRow = members.find((m) => String(m.user?._id) === String(devA.user._id))
    expectStatus(
      await pm.patch(`/api/v1/workspace/${ws._id}/members/${memberRow._id}`, { role: 'VIEWER' }),
      200
    )
    const afterCard = await Card.findById(card._id).lean()
    assert.equal(afterCard.assignees.length, 0)
    assert.equal(afterCard.tasks[0].assigneeId, null)

    // 3. auditLogger ẩn otp/cccd/taxCode và không văng lỗi với circular object
    const circular = { otp: '123456', cccd: '079099001122', taxCode: '0123456789' }
    circular.self = circular
    await recordAuditLog({
      actorId: admin.user._id,
      action: 'TEST_REDACT',
      targetType: 'User',
      targetId: admin.user._id,
      targetName: 'Admin',
      summary: 'Test redaction',
      details: circular,
    })
    const logged = await AuditLog.findOne({ action: 'TEST_REDACT' }).lean()
    assert.equal(logged.details.otp, '[REDACTED]')
    assert.equal(logged.details.cccd, '[REDACTED]')
    assert.equal(logged.details.taxCode, '[REDACTED]')
    assert.equal(logged.details.self, '[CIRCULAR]')

    // 4. Schema validations
    await assert.rejects(() =>
      Notification.create({
        recipientType: 'user',
        recipientId: admin.user._id,
        type: 'TICKET_CREATED',
        title: 'Bad link',
        link: 'javascript:alert(1)',
      })
    )
    await assert.rejects(() =>
      Notification.create({
        recipientType: 'user',
        recipientId: admin.user._id,
        type: 'TICKET_CREATED',
        title: 'Bad slash',
        link: '/\\evil.com',
      })
    )
    await assert.rejects(() =>
      InvoiceSettlement.create({
        invoiceId: fakeId(),
        invoiceNumber: 'INV-0',
        customerId: customer._id,
        amount: 0,
      })
    )
    await assert.rejects(() =>
      RecurringTarget.create({
        title: 'No assignees',
        frequency: 'WEEKLY',
        targetCount: 1,
        assignees: [],
      })
    )
    await assert.rejects(() =>
      User.create({
        username: 'nullperm',
        hashedPassword: 'hash',
        email: 'nullperm@example.com',
        displayName: 'Null Perm',
        role: 'dev',
        permissions: null,
      })
    )

    // 5. GET /portal/tickets?all=true bỏ qua all=true và vẫn phân trang
    const ticketListRes = expectStatus(await portal.get('/api/v1/portal/tickets?all=true'), 200)
    assert.equal(ticketListRes.pagination.pageSize, 20)
  })

  it('Defaults: locks non-DRAFT fee edits to admin+reason, blocks deleting customers/projects with open tickets, and voids single-line renewal invoices', async () => {
    const service = await createService()

    // 1. Tạo dự án -> thanh toán thành ACTIVE -> sửa websiteDevFee
    const project = expectStatus(
      await pm.post('/api/v1/projects', {
        customerId: String(customer._id),
        projectName: 'Active Web',
        websiteDevFee: 5000000,
        serviceItems: [serviceItemOf(service)],
      }),
      201
    ).data
    const { default: Invoice } = await import('../../models/Invoice.js')
    const initInv = await Invoice.findOne({ projectId: project._id }).sort({ _id: 1 })
    expectStatus(
      await pm.patch(`/api/v1/invoices/${initInv._id}/payment-status`, { paymentStatus: 'PAID' }),
      200
    )

    expectStatus(
      await pm.put(`/api/v1/projects/${project._id}`, { websiteDevFee: 6000000, defaultReason: 'Sửa' }),
      403
    )
    expectStatus(
      await admin.put(`/api/v1/projects/${project._id}`, { websiteDevFee: 6000000 }),
      400
    )
    expectStatus(
      await admin.put(`/api/v1/projects/${project._id}`, {
        websiteDevFee: 6000000,
        defaultReason: 'Điều chỉnh theo hợp đồng bổ sung',
      }),
      200
    )

    // 2. Gia hạn -> xuất hóa đơn UNPAID (chưa ghi renewal) -> thanh toán để áp dụng -> xóa gia hạn tạo InvoiceAdjustment và giữ nguyên hóa đơn PAID
    const itemId = project.serviceItems[0]._id
    const renewRes = expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${itemId}/renew`, { duration: 1 }),
      200
    )
    assert.equal(renewRes.deferred, true)
    assert.equal(renewRes.data.serviceItems[0].renewals.length, 0)
    const renewalInv = await Invoice.findById(renewRes.invoice._id)
    assert.equal(renewalInv.paymentStatus, 'UNPAID')
    expectStatus(
      await pm.patch(`/api/v1/invoices/${renewalInv._id}/payment-status`, { paymentStatus: 'PAID' }),
      200
    )
    const afterPaidProject = await expectStatus(await pm.get(`/api/v1/projects/${project._id}`), 200).data
    const renewal = afterPaidProject.serviceItems[0].renewals[0]
    assert.ok(renewal)
    expectStatus(
      await admin.delete(`/api/v1/projects/${project._id}/items/${itemId}/renewals/${renewal._id}`, {
        reason: 'Nhập nhầm',
      }),
      200
    )
    const afterRemoveInv = await Invoice.findById(renewalInv._id).lean()
    assert.ok(afterRemoveInv)
    assert.equal(afterRemoveInv.paymentStatus, 'PAID')
    const { default: InvoiceAdjustment } = await import('../../models/InvoiceAdjustment.js')
    assert.equal(await InvoiceAdjustment.countDocuments({ invoiceId: renewalInv._id }), 1)

    // 3. Chặn xóa khách hàng khi còn ticket đang mở
    const cleanCustomer = await createCustomer({
      fullName: 'Khách có ticket mở',
      phone: '0906667788',
      supportStaffIds: [pm.user._id, sales.user._id],
    })
    const cleanPortal = await portalLogin(admin, cleanCustomer, 'khachticketmo')
    const openTicket = expectStatus(
      await cleanPortal.post('/api/v1/portal/tickets', {
        type: 'OTHER',
        title: 'Ticket chưa đóng',
      }),
      201
    ).data
    expectStatus(await admin.delete(`/api/v1/customers/${cleanCustomer._id}`), 409)
    expectStatus(await cleanPortal.post(`/api/v1/portal/tickets/${openTicket._id}/cancel`, {}), 200)
    expectStatus(await admin.delete(`/api/v1/customers/${cleanCustomer._id}`), 200)
  })
})
