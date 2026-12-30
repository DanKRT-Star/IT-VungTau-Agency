import http from 'node:http'
import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { io as createClient } from 'socket.io-client'

import app from '../../app.js'
import { initSocketServer } from '../../modules/realtime/socketServer.js'
import { setIO } from '../../modules/realtime/socketHub.js'
import {
  useTestDB,
  api,
  loginAs,
  createCustomer,
  expectStatus,
} from '../setup/apiHelpers.js'

const PORTAL_PASSWORD = 'PortalPassword123!'

const waitForEvent = (socket, event, timeoutMs = 4000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for "${event}"`)), timeoutMs)
    socket.once(event, (data) => {
      clearTimeout(timer)
      resolve(data)
    })
  })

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

describe('Notification System API & Realtime', () => {
  useTestDB()

  let server, io, baseUrl
  let admin, pm, sales, dev, customerA, customerB, portalA, portalB
  const openSockets = []

  const track = (sock) => {
    openSockets.push(sock)
    return sock
  }

  before(async () => {
    server = http.createServer(app)
    io = initSocketServer(server, { allowedOrigins: ['http://localhost:5173', 'http://localhost:5174'] })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    baseUrl = `http://127.0.0.1:${server.address().port}`
  })

  after(async () => {
    for (const sock of openSockets) sock.disconnect()
    io?.close()
    setIO(null)
    await new Promise((resolve) => server.close(resolve))
  })

  beforeEach(async () => {
    while (openSockets.length > 0) openSockets.pop().disconnect()
    admin = await loginAs('admin')
    pm = await loginAs('pm')
    sales = await loginAs('sales')
    dev = await loginAs('dev')

    customerA = await createCustomer({
      fullName: 'Khách Thành Đạt',
      phone: '0905556677',
      supportStaffIds: [pm.user._id, sales.user._id],
    })
    customerB = await createCustomer({
      fullName: 'Khách Hòa Bình',
      phone: '0908889900',
      supportStaffIds: [sales.user._id],
    })
    portalA = await portalLoginAs(admin, customerA, 'thanhdat')
    portalB = await portalLoginAs(admin, customerB, 'hoabinh')
  })

  it('pushes realtime chat notifications, isolates recipients, and tracks read state', async () => {
    const sockPm = track(await connectSocket(baseUrl, pm.token))
    const sockSales = track(await connectSocket(baseUrl, sales.token))
    const sockCustA = track(await connectSocket(baseUrl, portalA.token))

    const pmNotifPromise = waitForEvent(sockPm, 'notification:new')
    const salesNotifPromise = waitForEvent(sockSales, 'notification:new')

    expectStatus(
      await portalA.post('/api/v1/portal/chat/conversation/messages', {
        body: 'Nhờ đội ngũ kiểm tra tên miền giúp mình.',
      }),
      201
    )

    const [pmEvt, salesEvt] = await Promise.all([pmNotifPromise, salesNotifPromise])
    assert.equal(pmEvt.notification.type, 'CHAT_MESSAGE')
    assert.equal(pmEvt.unreadCount, 1)
    assert.equal(salesEvt.unreadCount, 1)

    // Khách B và Dev không nhận được thông báo của khách A
    assert.equal(expectStatus(await portalB.get('/api/v1/portal/notifications'), 200).data.unreadCount, 0)
    assert.equal(expectStatus(await dev.get('/api/v1/notifications'), 200).data.unreadCount, 0)

    // Sales không thể đánh dấu đã đọc thông báo của PM
    expectStatus(await sales.patch(`/api/v1/notifications/${pmEvt.notification._id}/read`, {}), 404)

    // PM đánh dấu đã đọc 1 thông báo -> unreadCount về 0
    const readRes = expectStatus(
      await pm.patch(`/api/v1/notifications/${pmEvt.notification._id}/read`, {}),
      200
    )
    assert.equal(readRes.data.unreadCount, 0)
    assert.ok(readRes.data.notification.readAt)

    // PM trả lời -> khách A nhận thông báo realtime
    const custNotifPromise = waitForEvent(sockCustA, 'notification:new')
    const convA = expectStatus(await portalA.get('/api/v1/portal/chat/conversation'), 200).data
    expectStatus(
      await pm.post(`/api/v1/chat/conversations/${convA._id}/messages`, {
        body: 'Dạ mình đang kiểm tra ngay ạ.',
      }),
      201
    )
    const custEvt = await custNotifPromise
    assert.equal(custEvt.notification.link, '/chat')
    assert.equal(custEvt.unreadCount, 1)

    // Khách đánh dấu tất cả đã đọc
    const readAllRes = expectStatus(await portalA.patch('/api/v1/portal/notifications/read-all', {}), 200)
    assert.equal(readAllRes.data.unreadCount, 0)
  })

  it('notifies on ticket lifecycle (hiding internal notes) and workspace assignments', async () => {
    // 1. Khách tạo ticket -> PM/Sales nhận thông báo
    const ticketRes = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'OTHER',
        title: 'Hỗ trợ SSL',
        description: 'Gia hạn chứng chỉ SSL',
      }),
      201
    )
    const ticketId = ticketRes.data._id
    const pmList = expectStatus(await pm.get('/api/v1/notifications'), 200).data
    assert.ok(pmList.items.some((n) => n.type === 'TICKET_CREATED' && n.link === `/tickets/${ticketId}`))

    // 2. Ghi chú nội bộ KHÔNG gửi thông báo cho khách
    expectStatus(
      await pm.post(`/api/v1/tickets/${ticketId}/messages`, {
        body: 'Ghi chú nội bộ: kiểm tra nhà cung cấp',
        isInternalNote: true,
      }),
      201
    )
    assert.equal(expectStatus(await portalA.get('/api/v1/portal/notifications'), 200).data.unreadCount, 0)

    // 3. Phản hồi công khai + duyệt -> khách nhận 2 thông báo
    expectStatus(
      await pm.post(`/api/v1/tickets/${ticketId}/messages`, {
        body: 'Chúng tôi đang xử lý SSL cho bạn.',
        isInternalNote: false,
      }),
      201
    )
    expectStatus(
      await pm.patch(`/api/v1/tickets/${ticketId}/status`, { status: 'APPROVED' }),
      200
    )
    const custNotifs = expectStatus(await portalA.get('/api/v1/portal/notifications'), 200).data
    assert.equal(custNotifs.unreadCount, 2)
    assert.ok(custNotifs.items.some((n) => n.type === 'TICKET_MESSAGE'))
    assert.ok(custNotifs.items.some((n) => n.type === 'TICKET_STATUS'))

    // 4. Thêm dev vào workspace và giao thẻ -> dev nhận 2 thông báo
    const ws = expectStatus(await pm.post('/api/v1/workspace', { name: 'WS Thong Bao' }), 201).data
    expectStatus(
      await pm.post(`/api/v1/workspace/${ws._id}/members`, {
        userId: String(dev.user._id),
        role: 'MEMBER',
      }),
      201
    )
    const board = expectStatus(await pm.get(`/api/v1/workspace/${ws._id}/board`), 200).data
    expectStatus(
      await pm.post(`/api/v1/workspace/${ws._id}/board/cards`, {
        columnId: board.columns[0]._id,
        title: 'Cấu hình Nginx SSL',
        assignees: [String(dev.user._id)],
      }),
      201
    )
    const devNotifs = expectStatus(await dev.get('/api/v1/notifications'), 200).data
    assert.ok(devNotifs.items.some((n) => n.type === 'WORKSPACE_MEMBER' && n.link === `/workspace/${ws._id}`))
    assert.ok(devNotifs.items.some((n) => n.type === 'WORKSPACE_CARD' && n.link === `/workspace/${ws._id}`))
  })
})
