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
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for event "${event}"`)), timeoutMs)
    socket.once(event, (data) => {
      clearTimeout(timer)
      resolve(data)
    })
  })

const emitWithAck = (socket, event, payload) =>
  new Promise((resolve) => {
    socket.emit(event, payload, (res) => resolve(res))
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
  }
}

describe('Phase 5 — Realtime Chat & Workspace Socket.io', () => {
  useTestDB()

  let server, io, baseUrl
  let admin, pm, pm2, sales, dev, customerA, customerB, portalA, portalB
  const openSockets = []

  const track = (sock) => {
    openSockets.push(sock)
    return sock
  }

  before(async () => {
    server = http.createServer(app)
    io = initSocketServer(server, { allowedOrigins: ['http://localhost:5173', 'http://localhost:5174'] })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const addr = server.address()
    baseUrl = `http://127.0.0.1:${addr.port}`
  })

  after(async () => {
    for (const sock of openSockets) sock.disconnect()
    io?.close()
    setIO(null)
    await new Promise((resolve) => server.close(resolve))
  })

  beforeEach(async () => {
    while (openSockets.length > 0) {
      openSockets.pop().disconnect()
    }
    admin = await loginAs('admin')
    pm = await loginAs('pm')
    pm2 = await loginAs('pm')
    sales = await loginAs('sales')
    dev = await loginAs('dev')

    customerA = await createCustomer({
      fullName: 'Khách An Phát',
      phone: '0901112233',
      supportStaffIds: [pm.user._id, sales.user._id],
    })
    customerB = await createCustomer({
      fullName: 'Khách Minh Châu',
      phone: '0904445566',
      supportStaffIds: [pm2.user._id, sales.user._id],
    })

    portalA = await portalLoginAs(admin, customerA, 'anphat')
    portalB = await portalLoginAs(admin, customerB, 'minhchau')
  })

  it('rejects unauthenticated socket handshake', async () => {
    await assert.rejects(() => connectSocket(baseUrl, 'invalid-token'))
    await assert.rejects(() => connectSocket(baseUrl, ''))
  })

  it('supports 3-person group chat, sanitizes HTML, isolates conversations, and enforces socket rate limit', async () => {
    const convA = expectStatus(await portalA.get('/api/v1/portal/chat/conversation'), 200).data
    assert.equal(convA.hasAssignedSupport, true)
    assert.equal(convA.participants.length, 3)

    const sockCustA = track(await connectSocket(baseUrl, portalA.token))
    const sockPm = track(await connectSocket(baseUrl, pm.token))
    const sockSales = track(await connectSocket(baseUrl, sales.token))
    const sockCustB = track(await connectSocket(baseUrl, portalB.token))
    const sockPm2 = track(await connectSocket(baseUrl, pm2.token))

    assert.equal((await emitWithAck(sockCustA, 'chat:join', { conversationId: convA._id })).ok, true)
    assert.equal((await emitWithAck(sockPm, 'chat:join', { conversationId: convA._id })).ok, true)
    assert.equal((await emitWithAck(sockSales, 'chat:join', { conversationId: convA._id })).ok, true)

    // Khách khác & PM không phụ trách không vào được phòng chat
    assert.equal((await emitWithAck(sockCustB, 'chat:join', { conversationId: convA._id })).ok, false)
    assert.equal((await emitWithAck(sockPm2, 'chat:join', { conversationId: convA._id })).ok, false)
    expectStatus(await pm2.get(`/api/v1/chat/conversations/${convA._id}/messages`), 403)

    // Khách gửi tin có thẻ HTML -> được lọc sạch và phát realtime cho PM & Sales
    const pmMsgPromise = waitForEvent(sockPm, 'chat:message')
    const salesMsgPromise = waitForEvent(sockSales, 'chat:message')
    const sent = await emitWithAck(sockCustA, 'chat:send', {
      conversationId: convA._id,
      body: '<script>alert(1)</script>Chào đội hỗ trợ!',
    })
    assert.equal(sent.ok, true)
    assert.equal(sent.message.body, 'Chào đội hỗ trợ!')

    const [pmRecv, salesRecv] = await Promise.all([pmMsgPromise, salesMsgPromise])
    assert.equal(pmRecv.message.body, 'Chào đội hỗ trợ!')
    assert.equal(salesRecv.message.body, 'Chào đội hỗ trợ!')

    // PM đánh dấu đã xem -> phát chat:read
    const readPromise = waitForEvent(sockCustA, 'chat:read')
    const markRes = await emitWithAck(sockPm, 'chat:mark_read', { conversationId: convA._id })
    assert.equal(markRes.ok, true)
    const readEvt = await readPromise
    assert.equal(readEvt.principalType, 'user')

    // Giới hạn tốc độ gửi trên socket (15 tin / 10 giây)
    let gotRateLimited = false
    for (let i = 0; i < 18; i++) {
      const ack = await emitWithAck(sockSales, 'chat:send', {
        conversationId: convA._id,
        body: `Tin số ${i}`,
      })
      if (ack.status === 429) {
        gotRateLimited = true
        break
      }
    }
    assert.equal(gotRateLimited, true)
  })

  it('immediately evicts removed support staff from chat and disconnects locked customer sockets', async () => {
    const convA = expectStatus(await portalA.get('/api/v1/portal/chat/conversation'), 200).data
    const sockPm = track(await connectSocket(baseUrl, pm.token))
    const sockCustA = track(await connectSocket(baseUrl, portalA.token))

    assert.equal((await emitWithAck(sockPm, 'chat:join', { conversationId: convA._id })).ok, true)

    // Đổi PM phụ trách khách A từ pm -> pm2 -> pm mất quyền chat ngay lập tức
    const revokedPromise = waitForEvent(sockPm, 'chat:access_revoked')
    expectStatus(
      await admin.put(`/api/v1/customers/${customerA._id}`, {
        supportStaffIds: [String(pm2.user._id), String(sales.user._id)],
      }),
      200
    )
    const revokedEvt = await revokedPromise
    assert.equal(revokedEvt.conversationId, String(convA._id))
    assert.equal((await emitWithAck(sockPm, 'chat:join', { conversationId: convA._id })).ok, false)

    // Khóa tài khoản cổng khách -> socket khách bị ngắt ngay lập tức
    const custRevokedPromise = waitForEvent(sockCustA, 'auth:session_revoked')
    expectStatus(
      await admin.patch(`/api/v1/customers/${customerA._id}/portal-account`, {
        portalEnabled: false,
      }),
      200
    )
    await custRevokedPromise
  })

  it('broadcasts workspace board, card, comment, member removal, and target updates live', async () => {
    const ws = expectStatus(await pm.post('/api/v1/workspace', { name: 'WS Realtime' }), 201).data
    expectStatus(
      await pm.post(`/api/v1/workspace/${ws._id}/members`, {
        userId: String(dev.user._id),
        role: 'MEMBER',
      }),
      201
    )

    const sockCust = track(await connectSocket(baseUrl, portalA.token))
    const sockPm = track(await connectSocket(baseUrl, pm.token))
    const sockDev = track(await connectSocket(baseUrl, dev.token))

    // Khách không được vào phòng workspace / targets
    assert.equal((await emitWithAck(sockCust, 'workspace:join', { workspaceId: ws._id })).ok, false)
    assert.equal((await emitWithAck(sockCust, 'targets:join', {})).ok, false)

    assert.equal((await emitWithAck(sockPm, 'workspace:join', { workspaceId: ws._id })).ok, true)
    assert.equal((await emitWithAck(sockDev, 'workspace:join', { workspaceId: ws._id })).ok, true)
    assert.equal((await emitWithAck(sockDev, 'targets:join', {})).ok, true)

    // 1. Tạo cột -> dev nhận board:updated
    const boardPromise = waitForEvent(sockDev, 'board:updated')
    const colBoard = expectStatus(
      await pm.post(`/api/v1/workspace/${ws._id}/board/columns`, { name: 'Đang kiểm thử' }),
      201
    ).data
    const boardEvt = await boardPromise
    assert.ok(boardEvt.board.columns.some((c) => c.name === 'Đang kiểm thử'))

    // 2. Tạo thẻ -> dev nhận card:created
    const targetCol = colBoard.columns[0]
    const nextCol = colBoard.columns[1]
    const cardPromise = waitForEvent(sockDev, 'card:created')
    const card = expectStatus(
      await pm.post(`/api/v1/workspace/${ws._id}/board/cards`, {
        columnId: targetCol._id,
        title: 'Thiết kế trang chủ',
        assignees: [String(dev.user._id)],
      }),
      201
    ).data
    assert.equal((await cardPromise).card.title, 'Thiết kế trang chủ')

    // 3. Dev di chuyển thẻ -> PM nhận card:moved
    const movedPromise = waitForEvent(sockPm, 'card:moved')
    expectStatus(
      await dev.patch(`/api/v1/workspace/${ws._id}/board/cards/${card._id}/move`, {
        targetColumnId: nextCol._id,
      }),
      200
    )
    assert.equal((await movedPromise).cardId, String(card._id))

    // 4. Dev bình luận -> PM nhận card:comment_added
    const commentPromise = waitForEvent(sockPm, 'card:comment_added')
    expectStatus(
      await dev.post(`/api/v1/workspace/${ws._id}/board/cards/${card._id}/comments`, {
        content: 'Đã xong phần giao diện đầu trang',
      }),
      201
    )
    assert.equal((await commentPromise).comment.content, 'Đã xong phần giao diện đầu trang')

    // 5. Tạo chỉ tiêu -> dev nhận targets:changed
    const targetPromise = waitForEvent(sockDev, 'targets:changed')
    expectStatus(
      await pm.post('/api/v1/workspace/targets', {
        title: 'Viết blog',
        targetCount: 3,
        frequency: 'WEEKLY',
        assignees: [String(dev.user._id)],
      }),
      201
    )
    assert.equal((await targetPromise).action, 'created')

    // 6. Xóa thành viên -> dev nhận workspace:access_revoked
    const members = expectStatus(await pm.get(`/api/v1/workspace/${ws._id}/members`), 200).data
    const devMember = members.find((m) => String(m.user?._id) === String(dev.user._id))
    assert.ok(devMember)
    const evictedPromise = waitForEvent(sockDev, 'workspace:access_revoked')
    expectStatus(await pm.delete(`/api/v1/workspace/${ws._id}/members/${devMember._id}`), 200)
    assert.equal((await evictedPromise).workspaceId, String(ws._id))
  })

  it('disconnects sockets on signOut and role/permission change, and enforces customer.view on chat sockets', async () => {
    const convA = expectStatus(await portalA.get('/api/v1/portal/chat/conversation'), 200).data

    // 1. User nằm trong supportStaffIds nhưng thiếu quyền customer.view -> bị chặn cả REST lẫn Socket chat
    const noCustView = await loginAs('pm', { permissions: [] })
    await admin.put(`/api/v1/customers/${customerA._id}`, {
      supportStaffIds: [String(noCustView.user._id), String(sales.user._id)],
    })
    const sockNoView = track(await connectSocket(baseUrl, noCustView.token))
    assert.equal((await emitWithAck(sockNoView, 'chat:join', { conversationId: convA._id })).ok, false)
    assert.equal(
      (await emitWithAck(sockNoView, 'chat:send', { conversationId: convA._id, body: 'Lách quyền' })).ok,
      false
    )

    // 2. Đăng xuất (signOut) phải ngắt ngay kết nối Socket.io của phiên đó
    const sockSales = track(await connectSocket(baseUrl, sales.token))
    const logoutRevoke = waitForEvent(sockSales, 'auth:session_revoked')
    const signOutRes = await api()
      .post('/api/v1/auth/signout')
      .set('Cookie', sales.cookies)
    assert.equal(signOutRes.status, 204)
    await logoutRevoke

    // 3. Thu hồi quyền / đổi vai trò nhân viên phải thu hồi session & ngắt socket ngay
    const sockPm = track(await connectSocket(baseUrl, pm.token))
    const permRevoke = waitForEvent(sockPm, 'auth:session_revoked')
    expectStatus(
      await admin.patch(`/api/v1/auth/users/${pm.user._id}`, {
        permissions: ['project.lead', 'customer.view'],
      }),
      200
    )
    await permRevoke

    // 4. User.hashedPassword mặc định bị ẩn khi query thông thường
    const { default: User } = await import('../../models/User.js')
    const loadedUser = await User.findById(pm.user._id)
    assert.equal(loadedUser.hashedPassword, undefined)
  })
})
