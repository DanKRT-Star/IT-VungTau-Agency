let ioInstance = null

export const setIO = (io) => {
  ioInstance = io
}

export const getIO = () => ioInstance

export const principalRoom = (principalType, principalId) =>
  `principal:${principalType}:${String(principalId)}`

export const sessionRoom = (sessionId) => `session:${String(sessionId)}`
export const chatRoom = (conversationId) => `chat:${String(conversationId)}`
export const chatCustomerRoom = (conversationId) => `chat:${String(conversationId)}:customer`
export const workspaceRoom = (workspaceId) => `workspace:${String(workspaceId)}`
export const TARGETS_ROOM = 'targets:all'

export const emitToRoom = (room, event, payload) => {
  if (!ioInstance || !room) return
  ioInstance.to(room).emit(event, payload)
}

export const emitWorkspaceEvent = (workspaceId, event, payload) => {
  if (!ioInstance || !workspaceId) return
  ioInstance.to(workspaceRoom(workspaceId)).emit(event, {
    ...payload,
    workspaceId: String(workspaceId),
    at: new Date().toISOString(),
  })
}

export const emitTargetsEvent = (event, payload, assigneeIds = []) => {
  if (!ioInstance) return
  const rooms = new Set([TARGETS_ROOM])
  for (const id of assigneeIds || []) {
    if (id) rooms.add(principalRoom('user', id))
  }
  ioInstance.to([...rooms]).emit(event, {
    ...payload,
    at: new Date().toISOString(),
  })
}

export const emitChatEvent = (conversationId, event, payload) => {
  if (!ioInstance || !conversationId) return
  ioInstance.to(chatRoom(conversationId)).emit(event, payload)
}

export const disconnectSessions = async (sessionIds = []) => {
  if (!ioInstance || sessionIds.length === 0) return
  for (const sid of sessionIds) {
    const room = sessionRoom(sid)
    const sockets = await ioInstance.in(room).fetchSockets()
    for (const sock of sockets) {
      sock.emit('auth:session_revoked', { reason: 'Phiên đăng nhập đã kết thúc.' })
      sock.disconnect(true)
    }
  }
}

export const disconnectPrincipal = async (principalType, principalId, reason = 'Phiên đăng nhập đã kết thúc.') => {
  if (!ioInstance || !principalId) return
  const room = principalRoom(principalType, principalId)
  const sockets = await ioInstance.in(room).fetchSockets()
  for (const sock of sockets) {
    sock.emit('auth:session_revoked', { reason })
    sock.disconnect(true)
  }
}

export const evictUsersFromChat = async (conversationId, userIds = [], reason = 'Bạn không còn phụ trách khách hàng này.') => {
  if (!ioInstance || !conversationId || userIds.length === 0) return
  const room = chatRoom(conversationId)
  for (const uid of userIds) {
    const pRoom = principalRoom('user', uid)
    const sockets = await ioInstance.in(pRoom).fetchSockets()
    for (const sock of sockets) {
      if (sock.rooms.has(room)) {
        sock.leave(room)
      }
      sock.emit('chat:access_revoked', { conversationId: String(conversationId), reason })
    }
  }
}

export const evictUserFromWorkspace = async (workspaceId, userId, reason = 'Bạn không còn quyền truy cập workspace này.') => {
  if (!ioInstance || !workspaceId || !userId) return
  const wRoom = workspaceRoom(workspaceId)
  const pRoom = principalRoom('user', userId)
  const sockets = await ioInstance.in(pRoom).fetchSockets()
  for (const sock of sockets) {
    if (sock.rooms.has(wRoom)) {
      sock.leave(wRoom)
    }
    sock.emit('workspace:access_revoked', { workspaceId: String(workspaceId), reason })
  }
}

export const evictWorkspaceRoom = async (workspaceId, payload = {}) => {
  if (!ioInstance || !workspaceId) return
  const wRoom = workspaceRoom(workspaceId)
  ioInstance.to(wRoom).emit('workspace:archived', {
    ...payload,
    workspaceId: String(workspaceId),
    at: new Date().toISOString(),
  })
  const sockets = await ioInstance.in(wRoom).fetchSockets()
  for (const sock of sockets) {
    sock.leave(wRoom)
  }
}
