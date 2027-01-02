import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import { Server } from 'socket.io'
import Customer from '#models/Customer.js'
import Session from '#models/Session.js'
import User from '#models/User.js'
import Workspace from '#models/Workspace.js'
import { resolveWorkspaceRole } from '#domain/workspaceAccess.js'
import { hasPermission } from '#domain/permissions.js'
import { principalTypeFilter } from '#utils/sessions.js'
import {
  TARGETS_ROOM,
  chatCustomerRoom,
  chatRoom,
  principalRoom,
  sessionRoom,
  setIO,
  workspaceRoom,
} from './socketHub.js'
import {
  loadAuthorizedConversation,
  markConversationRead,
  sendChatMessage,
} from '#modules/chat/chatService.js'

const RATE_LIMIT_WINDOW_MS = 10_000
const RATE_LIMIT_MAX_EVENTS = 15
const CONTROL_RATE_LIMIT_MAX_EVENTS = 40

const MAX_RATE_BUCKETS = 10_000
const rateBuckets = new Map()
const controlRateBuckets = new Map()

const pruneOldBuckets = (map, now) => {
  for (const [key, timestamps] of map.entries()) {
    const fresh = timestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS)
    if (fresh.length === 0) map.delete(key)
    else map.set(key, fresh)
  }
  if (map.size >= MAX_RATE_BUCKETS) {
    const oldestKey = map.keys().next().value
    if (oldestKey !== undefined) map.delete(oldestKey)
  }
}

const checkBucket = (map, key, maxEvents) => {
  const now = Date.now()
  if (map.size >= MAX_RATE_BUCKETS) {
    pruneOldBuckets(map, now)
  }
  const timestamps = (map.get(key) || []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS)
  if (timestamps.length >= maxEvents) {
    map.set(key, timestamps)
    return false
  }
  timestamps.push(now)
  map.set(key, timestamps)
  return true
}

const checkSocketRateLimit = (principal) =>
  checkBucket(rateBuckets, `${principal.type}:${principal.id}`, RATE_LIMIT_MAX_EVENTS)

const checkControlRateLimit = (principal) =>
  checkBucket(
    controlRateBuckets,
    `${principal.type}:${principal.id}`,
    CONTROL_RATE_LIMIT_MAX_EVENTS
  )

const authenticateSocket = async (socket, next) => {
  try {
    const rawToken = socket.handshake.auth?.token
    const token =
      typeof rawToken === 'string'
        ? rawToken.replace(/^Bearer\s+/i, '').trim()
        : ''
    if (!token) {
      return next(new Error('Thiếu access token'))
    }

    let decoded
    try {
      decoded = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET, { algorithms: ['HS256'] })
    } catch {
      return next(new Error('Access token hết hạn hoặc không hợp lệ'))
    }

    if (decoded.typ === 'customer') {
      if (!decoded.customerId || !decoded.sid) {
        return next(new Error('Access token khách hàng không hợp lệ'))
      }
      const customer = await Customer.findById(decoded.customerId)
        .select('_id fullName username portalEnabled mustChangePassword')
        .lean()
      if (!customer || !customer.username || !customer.portalEnabled) {
        return next(new Error('Tài khoản khách hàng không khả dụng'))
      }
      if (customer.mustChangePassword) {
        return next(new Error('Vui lòng đổi mật khẩu tạm thời trước khi kết nối realtime'))
      }
      const activeSession = await Session.exists({
        _id: decoded.sid,
        userId: customer._id,
        expiresAt: { $gt: new Date() },
        ...principalTypeFilter('customer'),
      })
      if (!activeSession) {
        return next(new Error('Phiên đăng nhập đã kết thúc'))
      }
      socket.data.principal = {
        type: 'customer',
        id: String(customer._id),
        displayName: customer.fullName,
        role: 'customer',
        sid: String(decoded.sid),
      }
      return next()
    }

    if ((decoded.typ && decoded.typ !== 'user') || !decoded.userId || !decoded.sid) {
      return next(new Error('Access token không hợp lệ'))
    }
    const user = await User.findById(decoded.userId)
      .select('_id displayName username role permissions isActive')
      .lean()
    if (!user || !user.isActive) {
      return next(new Error('Tài khoản nhân sự không khả dụng'))
    }
    const activeSession = await Session.exists({
      _id: decoded.sid,
      userId: user._id,
      expiresAt: { $gt: new Date() },
      ...principalTypeFilter('user'),
    })
    if (!activeSession) {
      return next(new Error('Phiên đăng nhập đã kết thúc'))
    }
    socket.data.principal = {
      type: 'user',
      _id: user._id,
      id: String(user._id),
      displayName: user.displayName || user.username,
      role: user.role,
      permissions: user.permissions,
      sid: String(decoded.sid),
    }
    return next()
  } catch {
    return next(new Error('Không thể xác thực kết nối realtime'))
  }
}

const safeAck = (ack, payload) => {
  if (typeof ack === 'function') ack(payload)
}

export const initSocketServer = (httpServer, { allowedOrigins = [] } = {}) => {
  const io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true)
        if (allowedOrigins.includes(origin.replace(/\/+$/, ''))) return callback(null, true)
        return callback(new Error('Origin không được phép kết nối realtime'))
      },
      credentials: true,
    },
    maxHttpBufferSize: 16 * 1024,
  })

  io.use(authenticateSocket)

  io.on('connection', (socket) => {
    const principal = socket.data.principal
    socket.join(principalRoom(principal.type, principal.id))
    if (principal.sid) {
      socket.join(sessionRoom(principal.sid))
    }

    // ---- Chat realtime ----
    socket.on('chat:join', async (data, ack) => {
      if (!checkControlRateLimit(principal)) {
        safeAck(ack, { ok: false, status: 429, message: 'Thao tác quá nhanh, vui lòng thử lại sau.' })
        return
      }
      try {
        const conversationId = String(data?.conversationId || '')
        const { conversation } = await loadAuthorizedConversation(conversationId, principal)
        const room =
          principal.type === 'customer'
            ? chatCustomerRoom(conversation._id)
            : chatRoom(conversation._id)
        await socket.join(room)
        safeAck(ack, { ok: true, conversationId: String(conversation._id) })
      } catch (err) {
        safeAck(ack, { ok: false, message: err?.message || 'Không thể tham gia phòng chat' })
      }
    })

    socket.on('chat:leave', async (data) => {
      try {
        const conversationId = String(data?.conversationId || '')
        if (conversationId) {
          await socket.leave(chatRoom(conversationId))
          await socket.leave(chatCustomerRoom(conversationId))
        }
      } catch {
        // Bỏ qua payload không hợp lệ
      }
    })

    socket.on('chat:send', async (data, ack) => {
      if (!checkSocketRateLimit(principal)) {
        safeAck(ack, {
          ok: false,
          status: 429,
          message: 'Bạn gửi tin quá nhanh, vui lòng chờ vài giây.',
        })
        return
      }
      try {
        const { message } = await sendChatMessage({
          conversationId: String(data?.conversationId || ''),
          principal,
          rawBody: data?.body,
        })
        safeAck(ack, { ok: true, message })
      } catch (err) {
        safeAck(ack, {
          ok: false,
          status: err?.statusCode || 400,
          message: err?.message || 'Không thể gửi tin nhắn',
        })
      }
    })

    socket.on('chat:mark_read', async (data, ack) => {
      if (!checkControlRateLimit(principal)) {
        safeAck(ack, { ok: false, status: 429, message: 'Thao tác quá nhanh, vui lòng thử lại sau.' })
        return
      }
      try {
        const res = await markConversationRead({
          conversationId: String(data?.conversationId || ''),
          principal,
        })
        safeAck(ack, { ok: true, ...res })
      } catch (err) {
        safeAck(ack, { ok: false, message: err?.message || 'Không thể đánh dấu đã đọc' })
      }
    })

    // ---- Workspace & tiến độ công việc realtime (chỉ nhân sự nội bộ) ----
    socket.on('workspace:join', async (data, ack) => {
      if (principal.type !== 'user') {
        safeAck(ack, { ok: false, message: 'Không có quyền truy cập workspace' })
        return
      }
      if (!checkControlRateLimit(principal)) {
        safeAck(ack, { ok: false, status: 429, message: 'Thao tác quá nhanh, vui lòng thử lại sau.' })
        return
      }
      try {
        const workspaceId = String(data?.workspaceId || '').trim()
        if (!mongoose.isValidObjectId(workspaceId)) {
          safeAck(ack, { ok: false, message: 'Mã workspace không hợp lệ' })
          return
        }
        const exists = await Workspace.exists({ _id: workspaceId, archivedAt: null })
        if (!exists) {
          safeAck(ack, { ok: false, message: 'Không tìm thấy workspace' })
          return
        }
        const role = await resolveWorkspaceRole(principal, workspaceId)
        if (!role) {
          safeAck(ack, { ok: false, message: 'Bạn không có quyền truy cập workspace này' })
          return
        }
        await socket.join(workspaceRoom(workspaceId))
        safeAck(ack, { ok: true, workspaceId, role })
      } catch {
        safeAck(ack, { ok: false, message: 'Không thể tham gia workspace' })
      }
    })

    socket.on('workspace:leave', async (data) => {
      try {
        const workspaceId = String(data?.workspaceId || '')
        if (workspaceId) await socket.leave(workspaceRoom(workspaceId))
      } catch {
        // Bỏ qua payload không hợp lệ
      }
    })

    socket.on('targets:join', async (_data, ack) => {
      if (principal.type !== 'user') {
        safeAck(ack, { ok: false, message: 'Không có quyền truy cập chỉ tiêu' })
        return
      }
      if (!checkControlRateLimit(principal)) {
        safeAck(ack, { ok: false, status: 429, message: 'Thao tác quá nhanh, vui lòng thử lại sau.' })
        return
      }
      // Chỉ quản lý chỉ tiêu (target.manage) mới vào phòng chung targets:all;
      // nhân viên thường chỉ nhận cập nhật các chỉ tiêu được giao qua principalRoom cá nhân.
      if (hasPermission(principal, 'target.manage')) {
        await socket.join(TARGETS_ROOM)
        safeAck(ack, { ok: true, scope: 'all' })
        return
      }
      safeAck(ack, { ok: true, scope: 'assigned' })
    })

    socket.on('targets:leave', async () => {
      await socket.leave(TARGETS_ROOM)
    })

    socket.on('disconnect', () => {
      // Bucket tính theo principal nên tự hết hạn theo cửa sổ thời gian thay vì xóa khi đóng 1 tab
    })
  })

  setIO(io)
  return io
}
