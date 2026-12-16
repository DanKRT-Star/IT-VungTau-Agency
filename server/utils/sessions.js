import Session from '#models/Session.js'
import { closeOpenPresence } from '#utils/staffPresence.js'

// Đăng xuất các phiên khớp `filter`: đóng presence của từng phiên (để thống kê thời gian online không sai)
// rồi xóa phiên. Trả về số phiên đã thu hồi.
export const revokeSessions = async (filter) => {
  const sessions = await Session.find(filter).select('_id').lean()
  if (sessions.length === 0) return 0
  const endedAt = new Date()
  await Promise.all(sessions.map((session) => closeOpenPresence(session._id, endedAt)))
  await Session.deleteMany({ _id: { $in: sessions.map((session) => session._id) } })
  return sessions.length
}
