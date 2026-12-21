import jwt from 'jsonwebtoken'
import { StatusCodes } from 'http-status-codes'
import User from '#models/User.js'
import Session from '#models/Session.js'
import { fail } from '#utils/response.js'
import { hasAllPermissions, hasAnyPermission } from '#utils/permissions.js'

export const protectedRoute = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(' ')[1]
    if (!token) {
      return fail(res, StatusCodes.UNAUTHORIZED, 'Không tìm thấy access token')
    }

    let decoded
    try {
      decoded = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET, { algorithms: ['HS256'] })
    } catch {
      return fail(res, StatusCodes.UNAUTHORIZED, 'Access token hết hạn hoặc không hợp lệ')
    }

    const user = await User.findById(decoded.userId).select('-hashedPassword')
    if (!user) {
      return fail(res, StatusCodes.UNAUTHORIZED, 'Người dùng không tồn tại')
    }
    if (!user.isActive) {
      return fail(res, StatusCodes.FORBIDDEN, 'Tài khoản đã bị vô hiệu hóa')
    }

    // Phiên đã bị đăng xuất / thu hồi thì access token còn hạn cũng không dùng được nữa.
    // Token cũ (trước khi có sid) không có sid nên bỏ qua bước này.
    if (decoded.sid && !(await Session.exists({ _id: decoded.sid }))) {
      return fail(res, StatusCodes.UNAUTHORIZED, 'Phiên đăng nhập đã kết thúc')
    }

    req.user = user
    // sid có trong token mới; token cũ (trước khi thêm sid) sẽ là null
    req.auth = { sid: decoded.sid ? String(decoded.sid) : null }
    next()
  } catch (error) {
    next(error)
  }
}

// Yêu cầu người dùng có TẤT CẢ các quyền được liệt kê. Dùng sau protectedRoute.
export const requirePermission = (...permissions) => (req, res, next) => {
  if (!req.user) {
    return fail(res, StatusCodes.UNAUTHORIZED, 'Chưa xác thực người dùng')
  }
  if (!hasAllPermissions(req.user, permissions)) {
    return fail(res, StatusCodes.FORBIDDEN, 'Bạn không có quyền thực hiện thao tác này')
  }
  next()
}

// Chỉ cần có MỘT trong các quyền được liệt kê.
export const requireAnyPermission = (...permissions) => (req, res, next) => {
  if (!req.user) {
    return fail(res, StatusCodes.UNAUTHORIZED, 'Chưa xác thực người dùng')
  }
  if (!hasAnyPermission(req.user, permissions)) {
    return fail(res, StatusCodes.FORBIDDEN, 'Bạn không có quyền thực hiện thao tác này')
  }
  next()
}
