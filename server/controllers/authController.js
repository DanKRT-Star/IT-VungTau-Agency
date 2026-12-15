import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import { StatusCodes } from 'http-status-codes'
import User from '#models/User.js'
import Session from '#models/Session.js'
import Project from '#models/Project.js'
import StaffPresence from '#models/StaffPresence.js'
import { fail } from '#utils/response.js'
import { getAuditChanges, recordAuditLog } from '#utils/auditLogger.js'
import { closeOpenPresence } from '#utils/staffPresence.js'
import {
  REFRESH_GRACE_MS,
  REFRESH_TOKEN_TTL,
  generateRefreshToken,
  hashRefreshToken,
  sessionTokenFilter,
} from '#utils/refreshToken.js'

const ACCESS_TOKEN_TTL = '15m'
const ALLOWED_STAFF_ROLES = ['pm', 'dev']
const MIN_PASSWORD_LENGTH = 8
const MAX_PASSWORD_BYTES = 72 // bcrypt chỉ xử lý tối đa 72 byte
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Hash giả để vẫn chạy bcrypt khi không tìm thấy tài khoản, tránh lộ username có tồn tại qua thời gian phản hồi
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('khong-phai-mat-khau-that', 10)

const getRefreshCookieOptions = () => {
  const isProd = process.env.NODE_ENV === 'production'
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    maxAge: REFRESH_TOKEN_TTL,
  }
}

// sid = _id của Session đang đăng nhập. Gắn vào access token để các API cần biết phiên hiện tại
// (vd presence) không phải phụ thuộc cookie refresh token.
const signAccessToken = (user, sessionId) =>
  jwt.sign(
    { userId: user._id, role: user.role, sid: String(sessionId) },
    process.env.ACCESS_TOKEN_SECRET,
    { expiresIn: ACCESS_TOKEN_TTL }
  )

const toPublicUser = (user) => ({
  _id: user._id,
  username: user.username,
  email: user.email,
  displayName: user.displayName,
  role: user.role,
  isActive: user.isActive,
})

const toStaffUser = (user) => ({
  ...toPublicUser(user),
  phone: user.phone || '',
  createdAt: user.createdAt,
})

// Số dự án (chưa lưu trữ) mà PM này đang là người phụ trách
const countManagedProjects = (userId) =>
  Project.countDocuments({ leadId: userId, archivedAt: null })

const getStaffAccounts = async (req, res, next) => {
  try {
    // Admin xem đầy đủ. PM chỉ cần danh sách để mời thành viên vào dự án:
    // chỉ tài khoản đang hoạt động và không có số điện thoại, ngày tạo.
    const isAdmin = req.user.role === 'admin'
    const users = await User.find({
      role: { $in: ALLOWED_STAFF_ROLES },
      ...(isAdmin ? {} : { isActive: true }),
    })
      .select('_id username email displayName phone role isActive createdAt')
      .sort({ createdAt: -1, _id: -1 })
      .lean()

    return res.status(StatusCodes.OK).json({
      success: true,
      users: users.map(isAdmin ? toStaffUser : toPublicUser),
    })
  } catch (error) {
    next(error)
  }
}

// Chỉ admin mới có quyền cấp tài khoản mới cho nhân sự nội bộ
const createStaffAccount = async (req, res, next) => {
  try {
    const { username, password, email, displayName, role = 'dev', phone } = req.body

    if (!username || !password || !email || !displayName) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng nhập đầy đủ thông tin bắt buộc.')
    }
    if (String(password).length < MIN_PASSWORD_LENGTH) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        `Mật khẩu phải có ít nhất ${MIN_PASSWORD_LENGTH} ký tự.`
      )
    }

    if (Buffer.byteLength(String(password), 'utf8') > MAX_PASSWORD_BYTES) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Mật khẩu quá dài.')
    }
    if (!EMAIL_PATTERN.test(String(email).trim())) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Email không hợp lệ.')
    }

    const normalizedUsername = String(username).trim().toLowerCase()
    const normalizedEmail = String(email).trim().toLowerCase()
    const normalizedPhone = phone ? String(phone).trim() || undefined : undefined
    const normalizedRole = String(role).trim().toLowerCase()
    if (!ALLOWED_STAFF_ROLES.includes(normalizedRole)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Vai trò chỉ được phép là PM hoặc Dev.')
    }

    const conditions = [{ username: normalizedUsername }, { email: normalizedEmail }]
    if (normalizedPhone) conditions.push({ phone: normalizedPhone })

    const duplicate = await User.findOne({ $or: conditions })
    if (duplicate) {
      return fail(
        res,
        StatusCodes.CONFLICT,
        'Tên đăng nhập, email hoặc số điện thoại đã tồn tại.'
      )
    }

    const hashedPassword = await bcrypt.hash(String(password), 10)

    const userData = {
      username: normalizedUsername,
      email: normalizedEmail,
      hashedPassword,
      displayName: String(displayName).trim(),
      role: normalizedRole,
      isActive: true,
    }
    if (normalizedPhone) userData.phone = normalizedPhone

    let created
    try {
      created = await User.create(userData)
    } catch (error) {
      if (error.code === 11000) {
        return fail(
          res,
          StatusCodes.CONFLICT,
          'Tên đăng nhập, email hoặc số điện thoại đã tồn tại.'
        )
      }
      throw error
    }

    await recordAuditLog({
      req,
      actorId: req.user?._id || null,
      action: 'USER_CREATE',
      targetType: 'User',
      targetId: created._id,
      targetName: created.displayName,
      summary: `Cấp tài khoản "${created.username}" với vai trò ${created.role}`,
      details: {
        username: created.username,
        displayName: created.displayName,
        role: created.role,
      },
    })

    return res.status(StatusCodes.CREATED).json({
      success: true,
      message: 'Tạo tài khoản nội bộ thành công.',
      user: toPublicUser(created),
    })
  } catch (error) {
    next(error)
  }
}

const updateStaffAccount = async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body
      : {}
    const allowedFields = ['displayName', 'email', 'phone', 'role', 'isActive']
    const unsupportedFields = Object.keys(body).filter((field) => !allowedFields.includes(field))
    if (unsupportedFields.length > 0) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Có trường thông tin không được phép cập nhật.')
    }
    if (Object.keys(body).length === 0) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng cung cấp thông tin cần cập nhật.')
    }

    const set = {}
    const unset = {}
    if (Object.hasOwn(body, 'displayName')) {
      if (typeof body.displayName !== 'string' || !body.displayName.trim()) {
        return fail(res, StatusCodes.BAD_REQUEST, 'Tên hiển thị không được để trống.')
      }
      set.displayName = body.displayName.trim()
    }
    if (Object.hasOwn(body, 'email')) {
      if (typeof body.email !== 'string' || !EMAIL_PATTERN.test(body.email.trim())) {
        return fail(res, StatusCodes.BAD_REQUEST, 'Email không hợp lệ.')
      }
      set.email = body.email.trim().toLowerCase()
    }
    if (Object.hasOwn(body, 'phone')) {
      if (body.phone != null && typeof body.phone !== 'string') {
        return fail(res, StatusCodes.BAD_REQUEST, 'Số điện thoại không hợp lệ.')
      }
      const phone = String(body.phone || '').trim()
      if (phone) set.phone = phone
      else unset.phone = 1
    }
    if (Object.hasOwn(body, 'role')) {
      if (typeof body.role !== 'string') {
        return fail(res, StatusCodes.BAD_REQUEST, 'Vai trò chỉ được phép là PM hoặc Dev.')
      }
      const role = body.role.trim().toLowerCase()
      if (!ALLOWED_STAFF_ROLES.includes(role)) {
        return fail(res, StatusCodes.BAD_REQUEST, 'Vai trò chỉ được phép là PM hoặc Dev.')
      }
      set.role = role
    }
    if (Object.hasOwn(body, 'isActive')) {
      if (typeof body.isActive !== 'boolean') {
        return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái tài khoản không hợp lệ.')
      }
      set.isActive = body.isActive
    }

    const user = await User.findOne({
      _id: req.params.id,
      role: { $in: ALLOWED_STAFF_ROLES },
    })
    if (!user) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy tài khoản nhân sự.')

    // PM đang phụ trách dự án thì không được đổi vai trò (dự án sẽ không còn ai quản lý).
    // Admin cần chuyển người phụ trách sang PM khác trước.
    if (set.role && set.role !== user.role && user.role === 'pm') {
      const managedCount = await countManagedProjects(user._id)
      if (managedCount > 0) {
        return fail(
          res,
          StatusCodes.CONFLICT,
          `Không thể đổi vai trò: PM này đang phụ trách ${managedCount} dự án. Hãy chuyển người phụ trách sang PM khác trước.`
        )
      }
    }

    const duplicateConditions = []
    if (set.email) duplicateConditions.push({ email: set.email, _id: { $ne: user._id } })
    if (set.phone) duplicateConditions.push({ phone: set.phone, _id: { $ne: user._id } })
    if (
      duplicateConditions.length > 0 &&
      (await User.exists({ $or: duplicateConditions }))
    ) {
      return fail(res, StatusCodes.CONFLICT, 'Email hoặc số điện thoại đã được sử dụng.')
    }

    const update = { $set: set }
    if (Object.keys(unset).length > 0) update.$unset = unset

    let updated
    try {
      updated = await User.findOneAndUpdate(
        { _id: user._id, role: { $in: ALLOWED_STAFF_ROLES } },
        update,
        { new: true, runValidators: true }
      )
    } catch (error) {
      if (error.code === 11000) {
        return fail(res, StatusCodes.CONFLICT, 'Email hoặc số điện thoại đã được sử dụng.')
      }
      throw error
    }
    if (!updated) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy tài khoản nhân sự.')

    // Vẫn cho vô hiệu hóa ngay (cắt quyền truy cập), nhưng báo để admin chuyển dự án cho PM khác
    let managedProjectCount = 0
    if (!updated.isActive && user.isActive && updated.role === 'pm') {
      managedProjectCount = await countManagedProjects(updated._id)
    }

    if (!updated.isActive) {
      const sessions = await Session.find({ userId: user._id }).select('_id').lean()
      const endedAt = new Date()
      await Promise.all(
        sessions.map((session) => closeOpenPresence(session._id, endedAt))
      )
      await Session.deleteMany({ userId: user._id })
    }

    const changes = getAuditChanges(user, updated, allowedFields)
    if (changes.length > 0) {
      await recordAuditLog({
        req,
        action: 'USER_UPDATE',
        targetType: 'User',
        targetId: updated._id,
        targetName: updated.displayName,
        summary: `Cập nhật tài khoản "${updated.username}"`,
        details: { changes },
      })
    }

    return res.status(StatusCodes.OK).json({
      success: true,
      message:
        managedProjectCount > 0
          ? `Cập nhật tài khoản thành công. Lưu ý: PM này còn phụ trách ${managedProjectCount} dự án, hãy chuyển người phụ trách sang PM khác.`
          : 'Cập nhật tài khoản thành công.',
      managedProjectCount,
      user: toStaffUser(updated),
    })
  } catch (error) {
    next(error)
  }
}

const deactivateStaffAccount = async (req, res, next) => {
  try {
    const user = await User.findOne({
      _id: req.params.id,
      role: { $in: ALLOWED_STAFF_ROLES },
    })
    if (!user) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy tài khoản nhân sự.')

    let managedProjectCount = 0
    if (user.isActive) {
      if (user.role === 'pm') managedProjectCount = await countManagedProjects(user._id)
      user.isActive = false
      await user.save()
      await recordAuditLog({
        req,
        action: 'USER_DEACTIVATE',
        targetType: 'User',
        targetId: user._id,
        targetName: user.displayName,
        summary: `Vô hiệu hóa tài khoản "${user.username}"`,
        details: { username: user.username, role: user.role },
      })
    }
    const sessions = await Session.find({ userId: user._id }).select('_id').lean()
    const endedAt = new Date()
    await Promise.all(sessions.map((session) => closeOpenPresence(session._id, endedAt)))
    await Session.deleteMany({ userId: user._id })

    return res.status(StatusCodes.OK).json({
      success: true,
      message:
        managedProjectCount > 0
          ? `Đã vô hiệu hóa tài khoản. Lưu ý: PM này còn phụ trách ${managedProjectCount} dự án, hãy chuyển người phụ trách sang PM khác.`
          : 'Đã vô hiệu hóa tài khoản.',
      managedProjectCount,
      user: toStaffUser(user),
    })
  } catch (error) {
    next(error)
  }
}

const signIn = async (req, res, next) => {
  try {
    const { username, password } = req.body
    if (!username || !password) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng nhập đầy đủ thông tin.')
    }

    const normalizedUsername = String(username).trim().toLowerCase()
    const user = await User.findOne({ username: normalizedUsername })
    if (!user) {
      await bcrypt.compare(String(password), DUMMY_PASSWORD_HASH)
      await recordAuditLog({
        req,
        action: 'AUTH_LOGIN',
        targetType: 'User',
        targetName: normalizedUsername,
        outcome: 'failure',
        summary: 'Đăng nhập thất bại: không tìm thấy tài khoản',
        details: { username: normalizedUsername },
      })
      return fail(res, StatusCodes.UNAUTHORIZED, 'Tên đăng nhập hoặc mật khẩu không đúng.')
    }

    const passwordCorrect = await bcrypt.compare(String(password), user.hashedPassword)
    if (!passwordCorrect) {
      await recordAuditLog({
        req,
        actorId: user._id,
        action: 'AUTH_LOGIN',
        targetType: 'User',
        targetId: user._id,
        targetName: user.displayName,
        outcome: 'failure',
        summary: 'Đăng nhập thất bại: mật khẩu không đúng',
        details: { username: user.username },
      })
      return fail(res, StatusCodes.UNAUTHORIZED, 'Tên đăng nhập hoặc mật khẩu không đúng.')
    }

    // Kiểm tra khóa sau khi đúng mật khẩu để không lộ trạng thái tài khoản cho người dò
    if (!user.isActive) {
      await recordAuditLog({
        req,
        actorId: user._id,
        action: 'AUTH_LOGIN',
        targetType: 'User',
        targetId: user._id,
        targetName: user.displayName,
        outcome: 'failure',
        summary: 'Đăng nhập bị từ chối: tài khoản đã bị khóa',
        details: { username: user.username },
      })
      return fail(res, StatusCodes.FORBIDDEN, 'Tài khoản đã bị khóa. Vui lòng liên hệ Admin.')
    }

    const newRefreshToken = generateRefreshToken()

    const authSession = await Session.create({
      userId: user._id,
      refreshToken: hashRefreshToken(newRefreshToken), // DB chỉ lưu hash
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL),
    })
    const accessToken = signAccessToken(user, authSession._id)
    if (ALLOWED_STAFF_ROLES.includes(user.role)) {
      const now = new Date()
      await StaffPresence.create({
        userId: user._id,
        authSessionId: authSession._id,
        startedAt: now,
        lastActivityAt: now,
      })
    }

    await recordAuditLog({
      req,
      actorId: user._id,
      action: 'AUTH_LOGIN',
      targetType: 'User',
      targetId: user._id,
      targetName: user.displayName,
      summary: `Đăng nhập thành công với tài khoản "${user.username}"`,
      details: { username: user.username, role: user.role },
    })

    res.cookie('refreshToken', newRefreshToken, getRefreshCookieOptions())

    return res.status(StatusCodes.OK).json({
      success: true,
      message: `Chào mừng ${user.displayName} đã đăng nhập!`,
      accessToken,
      user: toPublicUser(user),
    })
  } catch (error) {
    next(error)
  }
}

const refreshToken = async (req, res, next) => {
  try {
    const token = req.cookies?.refreshToken
    if (typeof token !== 'string' || !token) {
      return fail(res, StatusCodes.UNAUTHORIZED, 'Không tìm thấy refresh token')
    }

    const now = new Date()
    const tokenHash = hashRefreshToken(token)

    let session = await Session.findOne({ refreshToken: tokenHash })
    let alreadyRotated = false
    if (!session) {
      // Token vừa bị request khác xoay (nhiều tab refresh cùng lúc): chấp nhận trong khoảng ân hạn ngắn
      session = await Session.findOne({
        previousRefreshToken: tokenHash,
        rotatedAt: { $gt: new Date(now.getTime() - REFRESH_GRACE_MS) },
      })
      if (!session) {
        return fail(res, StatusCodes.FORBIDDEN, 'Refresh token không hợp lệ')
      }
      alreadyRotated = true
    }

    if (session.expiresAt <= now) {
      await Session.deleteOne({ _id: session._id })
      res.clearCookie('refreshToken', getRefreshCookieOptions())
      return fail(res, StatusCodes.FORBIDDEN, 'Refresh token đã hết hạn')
    }

    const user = await User.findById(session.userId).select('-hashedPassword')
    if (!user || !user.isActive) {
      await Session.deleteOne({ _id: session._id })
      res.clearCookie('refreshToken', getRefreshCookieOptions())
      return fail(res, StatusCodes.FORBIDDEN, 'Tài khoản không khả dụng')
    }

    if (!alreadyRotated) {
      const nextToken = generateRefreshToken()
      // Điều kiện refreshToken = hash cũ làm bước xoay nguyên tử: chỉ một request thắng.
      // Request song song còn lại nhận null và chỉ lấy access token mới (cookie mới do request thắng đặt).
      const rotated = await Session.findOneAndUpdate(
        { _id: session._id, refreshToken: tokenHash },
        {
          $set: {
            refreshToken: hashRefreshToken(nextToken),
            previousRefreshToken: tokenHash,
            rotatedAt: now,
            expiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL),
          },
        }
      )
      if (rotated) {
        res.cookie('refreshToken', nextToken, getRefreshCookieOptions())
      } else if (!(await Session.exists({ _id: session._id, previousRefreshToken: tokenHash }))) {
        // Không phải do xoay song song mà session đã bị xóa (vd đăng xuất ở tab khác)
        return fail(res, StatusCodes.FORBIDDEN, 'Refresh token không hợp lệ')
      }
    }

    return res.status(StatusCodes.OK).json({
      success: true,
      accessToken: signAccessToken(user, session._id),
    })
  } catch (error) {
    next(error)
  }
}

const signOut = async (req, res, next) => {
  try {
    const token = req.cookies?.refreshToken
    let session = null
    if (typeof token === 'string' && token) {
      // Cookie cũ vẫn hợp lệ trong khoảng ân hạn ngay sau khi xoay token
      session = await Session.findOneAndDelete(sessionTokenFilter(token))
    }
    res.clearCookie('refreshToken', getRefreshCookieOptions())

    if (session?.userId) {
      await closeOpenPresence(session._id, new Date())
      const user = await User.findById(session.userId).select('displayName')
      await recordAuditLog({
        req,
        actorId: session.userId,
        action: 'AUTH_LOGOUT',
        targetType: 'User',
        targetId: session.userId,
        targetName: user?.displayName || String(session.userId),
        summary: 'Người dùng đăng xuất',
      })
    }

    return res.sendStatus(StatusCodes.NO_CONTENT)
  } catch (error) {
    next(error)
  }
}


export {
  createStaffAccount,
  deactivateStaffAccount,
  getStaffAccounts,
  refreshToken,
  signIn,
  signOut,
  updateStaffAccount,
}