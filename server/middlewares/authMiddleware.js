import jwt from 'jsonwebtoken'
import { StatusCodes } from 'http-status-codes'
import User from '#models/User.js'
import Customer from '#models/Customer.js'
import Session from '#models/Session.js'
import { fail } from '#utils/response.js'
import { hasAllPermissions, hasAnyPermission } from '#domain/permissions.js'
import { principalTypeFilter } from '#utils/sessions.js'

const extractBearerToken = (req) => req.headers.authorization?.split(' ')[1]

const verifyAccessJwt = (token) =>
  jwt.verify(token, process.env.ACCESS_TOKEN_SECRET, { algorithms: ['HS256'] })

export const protectedRoute = async (req, res, next) => {
  try {
    const token = extractBearerToken(req)
    if (!token) {
      return fail(res, StatusCodes.UNAUTHORIZED, 'Không tìm thấy access token')
    }

    let decoded
    try {
      decoded = verifyAccessJwt(token)
    } catch {
      return fail(res, StatusCodes.UNAUTHORIZED, 'Access token hết hạn hoặc không hợp lệ')
    }

    // Chặn token của cổng khách hàng (typ: 'customer') hoặc token thiếu sid/userId gọi vào API nội bộ
    if ((decoded.typ && decoded.typ !== 'user') || !decoded.userId || !decoded.sid) {
      return fail(res, StatusCodes.UNAUTHORIZED, 'Access token không hợp lệ')
    }

    const user = await User.findById(decoded.userId).select('-hashedPassword')
    if (!user) {
      return fail(res, StatusCodes.UNAUTHORIZED, 'Người dùng không tồn tại')
    }
    if (!user.isActive) {
      return fail(res, StatusCodes.FORBIDDEN, 'Tài khoản đã bị vô hiệu hóa')
    }

    // Phiên đã bị đăng xuất / thu hồi thì access token còn hạn cũng không dùng được nữa.
    if (
      !(await Session.exists({
        _id: decoded.sid,
        userId: user._id,
        expiresAt: { $gt: new Date() },
        ...principalTypeFilter('user'),
      }))
    ) {
      return fail(res, StatusCodes.UNAUTHORIZED, 'Phiên đăng nhập đã kết thúc')
    }

    req.user = user
    req.auth = { sid: String(decoded.sid), typ: 'user' }
    next()
  } catch (error) {
    next(error)
  }
}

// Middleware riêng cho cổng khách hàng: chỉ chấp nhận JWT có typ === 'customer'
export const protectedCustomerRoute = async (req, res, next) => {
  try {
    const token = extractBearerToken(req)
    if (!token) {
      return fail(res, StatusCodes.UNAUTHORIZED, 'Không tìm thấy access token')
    }

    let decoded
    try {
      decoded = verifyAccessJwt(token)
    } catch {
      return fail(res, StatusCodes.UNAUTHORIZED, 'Access token hết hạn hoặc không hợp lệ')
    }

    if (decoded.typ !== 'customer' || !decoded.customerId || !decoded.sid) {
      return fail(res, StatusCodes.UNAUTHORIZED, 'Access token không hợp lệ cho cổng khách hàng')
    }

    const customer = await Customer.findById(decoded.customerId).populate(
      'supportStaffIds',
      'displayName role phone email permissions isActive'
    )
    if (!customer || !customer.username) {
      return fail(res, StatusCodes.UNAUTHORIZED, 'Tài khoản khách hàng không tồn tại')
    }
    if (!customer.portalEnabled) {
      return fail(res, StatusCodes.FORBIDDEN, 'Tài khoản cổng khách hàng đã bị khóa')
    }

    if (
      !(await Session.exists({
        _id: decoded.sid,
        userId: customer._id,
        expiresAt: { $gt: new Date() },
        ...principalTypeFilter('customer'),
      }))
    ) {
      return fail(res, StatusCodes.UNAUTHORIZED, 'Phiên đăng nhập đã kết thúc')
    }

    const isAllowedWhileMustChange =
      req.baseUrl === '/api/v1/portal/auth' &&
      (req.path === '/me' || req.path === '/change-password')
    if (customer.mustChangePassword && !isAllowedWhileMustChange) {
      return fail(
        res,
        StatusCodes.FORBIDDEN,
        'Vui lòng đổi mật khẩu tạm thời trước khi sử dụng hệ thống.'
      )
    }

    req.customer = customer
    req.auth = { sid: String(decoded.sid), typ: 'customer' }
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
