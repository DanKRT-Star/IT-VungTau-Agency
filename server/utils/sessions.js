import Session from '#models/Session.js'
import { closeOpenPresence } from '#utils/staffPresence.js'
import { disconnectSessions } from '#modules/realtime/socketHub.js'

// Phiên nội bộ cũ trước khi có principalType vẫn được hiểu là 'user',
// còn phiên 'customer' luôn tách biệt hoàn toàn để /auth/refresh nội bộ không bao giờ đụng vào phiên khách.
export const principalTypeFilter = (principalType = 'user') =>
  principalType === 'customer'
    ? { principalType: 'customer' }
    : { principalType: { $ne: 'customer' } }

// Đăng xuất các phiên khớp `filter`: đóng presence của từng phiên nội bộ (để thống kê thời gian online không sai),
// xóa phiên rồi ngắt ngay mọi kết nối Socket.io của các phiên đó. Trả về số phiên đã thu hồi.
export const revokeSessions = async (filter) => {
  const sessions = await Session.find(filter).select('_id principalType').lean()
  if (sessions.length === 0) return 0
  const endedAt = new Date()
  const staffSessions = sessions.filter((s) => s.principalType !== 'customer')
  if (staffSessions.length > 0) {
    await Promise.all(staffSessions.map((session) => closeOpenPresence(session._id, endedAt)))
  }
  const sessionIds = sessions.map((session) => session._id)
  await Session.deleteMany({ _id: { $in: sessionIds } })
  await disconnectSessions(sessionIds).catch(() => {})
  return sessions.length
}
