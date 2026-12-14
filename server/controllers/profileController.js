import bcrypt from 'bcrypt'
import { StatusCodes } from 'http-status-codes'
import User from '#models/User.js'
import Session from '#models/Session.js'
import { fail } from '#utils/response.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { closeOpenPresence } from '#utils/staffPresence.js'
import { hashRefreshToken } from '#utils/refreshToken.js'

const MIN_PASSWORD_LENGTH = 8
const MAX_PASSWORD_BYTES = 72 // bcrypt chỉ xử lý tối đa 72 byte

// GET /auth/me
// protectedRoute đã xác thực token và gắn user (không có hashedPassword) vào req.user
export const getMe = (req, res) => {
  const { _id, username, email, displayName, role, phone, isActive } = req.user
  return res.status(StatusCodes.OK).json({
    success: true,
    user: { _id, username, email, displayName, role, phone: phone || '', isActive },
  })
}

// POST /auth/change-password   body: { currentPassword, newPassword }
export const changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body ?? {}

    if (
      typeof currentPassword !== 'string' ||
      typeof newPassword !== 'string' ||
      !currentPassword ||
      !newPassword
    ) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        'Vui lòng nhập mật khẩu hiện tại và mật khẩu mới.'
      )
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        `Mật khẩu mới phải có ít nhất ${MIN_PASSWORD_LENGTH} ký tự.`
      )
    }
    if (Buffer.byteLength(newPassword, 'utf8') > MAX_PASSWORD_BYTES) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Mật khẩu mới quá dài.')
    }
    if (newPassword === currentPassword) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        'Mật khẩu mới phải khác mật khẩu hiện tại.'
      )
    }

    // req.user không chứa hashedPassword nên phải đọc lại từ DB
    const user = await User.findById(req.user._id)
    if (!user) {
      return fail(res, StatusCodes.NOT_FOUND, 'Người dùng không tồn tại.')
    }

    const passwordCorrect = await bcrypt.compare(currentPassword, user.hashedPassword)
    if (!passwordCorrect) {
      // Cố ý trả 400, KHÔNG dùng 401/403: frontend hiểu 401/403 là phiên hết hạn
      // và sẽ tự refresh/đăng xuất.
      return fail(res, StatusCodes.BAD_REQUEST, 'Mật khẩu hiện tại không đúng.')
    }

    user.hashedPassword = await bcrypt.hash(newPassword, 10)
    await user.save()

    // Đăng xuất các thiết bị khác, chỉ giữ phiên đang dùng.
    // Đóng presence của từng phiên bị xóa để thống kê thời gian online không bị sai.
    const currentRefreshToken = req.cookies?.refreshToken
    const currentTokenHash =
      typeof currentRefreshToken === 'string' && currentRefreshToken
        ? hashRefreshToken(currentRefreshToken)
        : null
    const otherSessions = await Session.find({
      userId: user._id,
      ...(currentTokenHash
        ? { refreshToken: { $ne: currentTokenHash }, previousRefreshToken: { $ne: currentTokenHash } }
        : {}),
    })
      .select('_id')
      .lean()

    if (otherSessions.length > 0) {
      const endedAt = new Date()
      await Promise.all(otherSessions.map((s) => closeOpenPresence(s._id, endedAt)))
      await Session.deleteMany({ _id: { $in: otherSessions.map((s) => s._id) } })
    }

    await recordAuditLog({
      req,
      actorId: user._id,
      action: 'USER_CHANGE_PASSWORD',
      targetType: 'User',
      targetId: user._id,
      targetName: user.displayName,
      summary: `Đổi mật khẩu tài khoản "${user.username}"`,
    })

    return res
      .status(StatusCodes.OK)
      .json({ success: true, message: 'Đổi mật khẩu thành công.' })
  } catch (error) {
    next(error)
  }
}