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
import { STAFF_ROLES, BCRYPT_COST, MIN_PASSWORD_LENGTH } from '#utils/constants.js'
import { revokeSessions } from '#utils/sessions.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import {
  buildPaginationMeta,
  buildSearchRegex,
  getAsString,
  parsePagination,
  readSearchQuery,
} from '#utils/pagination.js'

const ACCESS_TOKEN_TTL = '15m'
const MAX_PASSWORD_BYTES = 72
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Hash giả để vẫn chạy bcrypt khi không tìm thấy tài khoản, tránh lộ username có tồn tại qua thời gian phản hồi
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('khong-phai-mat-khau-that', BCRYPT_COST)

const getRefreshCookieOptions = () => {
  const isProd = process.env.NODE_ENV === 'production'
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    maxAge: REFRESH_TOKEN_TTL,
  }
}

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

const countManagedProjects = (userId) =>
  Project.countDocuments({ leadId: userId, archivedAt: null })

const STAFF_ROLE_SEARCH_LABELS = {
  pm: 'Project Manager',
  dev: 'Developer',
}

const getStaffAccounts = asyncHandler(async (req, res) => {
  const paging = parsePagination(req.query, { defaultPageSize: 20 })
  if (paging.error) return fail(res, StatusCodes.BAD_REQUEST, paging.error)

  const search = readSearchQuery(req.query.q)
  if (search.error) return fail(res, StatusCodes.BAD_REQUEST, search.error)

  const roleParam = getAsString(req.query.role).toLowerCase()
  let roleFilter = { $in: STAFF_ROLES }
  if (roleParam && roleParam !== 'all') {
    if (!STAFF_ROLES.includes(roleParam)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Vai trò lọc không hợp lệ.')
    }
    roleFilter = roleParam
  }

  const isAdmin = req.user.role === 'admin'
  const filter = {
    role: roleFilter,
    ...(isAdmin ? {} : { isActive: true }),
  }

  const regex = buildSearchRegex(search.value)
  if (regex) {
    const orConditions = [
      { displayName: regex },
      { username: regex },
      { email: regex },
      { phone: regex },
    ]
    const matchingRoles = STAFF_ROLES.filter(
      (role) => regex.test(role) || regex.test(STAFF_ROLE_SEARCH_LABELS[role])
    )
    if (matchingRoles.length > 0 && typeof roleFilter !== 'string') {
      orConditions.push({ role: { $in: matchingRoles } })
    }
    filter.$or = orConditions
  }

  const listQuery = User.find(filter)
    .select('_id username email displayName phone role isActive createdAt')
    .sort({ createdAt: -1, _id: -1 })
  if (!paging.all) listQuery.skip(paging.skip).limit(paging.pageSize)

  const [users, total] = await Promise.all([
    listQuery.lean(),
    User.countDocuments(filter),
  ])

  return res.status(StatusCodes.OK).json({
    success: true,
    users: users.map(isAdmin ? toStaffUser : toPublicUser),
    pagination: buildPaginationMeta(paging, total),
  })
})

const createStaffAccount = asyncHandler(async (req, res) => {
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
  if (!STAFF_ROLES.includes(normalizedRole)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Vai trò chỉ được phép là PM hoặc Dev.')
  }

  const conditions = [{ username: normalizedUsername }, { email: normalizedEmail }]
  if (normalizedPhone) conditions.push({ phone: normalizedPhone })

  const duplicate = await User.findOne({ $or: conditions })
  if (duplicate) {
    return fail(res, StatusCodes.CONFLICT, 'Tên đăng nhập, email hoặc số điện thoại đã tồn tại.')
  }

  const hashedPassword = await bcrypt.hash(String(password), BCRYPT_COST)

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
      return fail(res, StatusCodes.CONFLICT, 'Tên đăng nhập, email hoặc số điện thoại đã tồn tại.')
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
})

const updateStaffAccount = asyncHandler(async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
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
    if (!STAFF_ROLES.includes(role)) {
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
    role: { $in: STAFF_ROLES },
  })
  if (!user) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy tài khoản nhân sự.')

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
  if (duplicateConditions.length > 0 && (await User.exists({ $or: duplicateConditions }))) {
    return fail(res, StatusCodes.CONFLICT, 'Email hoặc số điện thoại đã được sử dụng.')
  }

  const update = { $set: set }
  if (Object.keys(unset).length > 0) update.$unset = unset

  let updated
  try {
    updated = await User.findOneAndUpdate({ _id: user._id, role: { $in: STAFF_ROLES } }, update, {
      returnDocument: 'after',
      runValidators: true,
    })
  } catch (error) {
    if (error.code === 11000) {
      return fail(res, StatusCodes.CONFLICT, 'Email hoặc số điện thoại đã được sử dụng.')
    }
    throw error
  }
  if (!updated) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy tài khoản nhân sự.')

  let managedProjectCount = 0
  if (!updated.isActive) {
    if (user.isActive && updated.role === 'pm') {
      managedProjectCount = await countManagedProjects(updated._id)
    }
    await revokeSessions({ userId: user._id })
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
})

const deactivateStaffAccount = asyncHandler(async (req, res) => {
  const user = await User.findOne({
    _id: req.params.id,
    role: { $in: STAFF_ROLES },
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
  await revokeSessions({ userId: user._id })

  return res.status(StatusCodes.OK).json({
    success: true,
    message:
      managedProjectCount > 0
        ? `Đã vô hiệu hóa tài khoản. Lưu ý: PM này còn phụ trách ${managedProjectCount} dự án, hãy chuyển người phụ trách sang PM khác.`
        : 'Đã vô hiệu hóa tài khoản.',
    managedProjectCount,
    user: toStaffUser(user),
  })
})

const signIn = asyncHandler(async (req, res) => {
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
    refreshToken: hashRefreshToken(newRefreshToken),
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL),
  })
  const accessToken = signAccessToken(user, authSession._id)

  if (STAFF_ROLES.includes(user.role)) {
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
})

const refreshToken = asyncHandler(async (req, res) => {
  const token = req.cookies?.refreshToken
  if (typeof token !== 'string' || !token) {
    return fail(res, StatusCodes.UNAUTHORIZED, 'Không tìm thấy refresh token')
  }

  const now = new Date()
  const tokenHash = hashRefreshToken(token)

  let session = await Session.findOne({ refreshToken: tokenHash })
  let alreadyRotated = false
  if (!session) {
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
      return fail(res, StatusCodes.FORBIDDEN, 'Refresh token không hợp lệ')
    }
  }

  return res.status(StatusCodes.OK).json({
    success: true,
    accessToken: signAccessToken(user, session._id),
  })
})

const signOut = asyncHandler(async (req, res) => {
  const token = req.cookies?.refreshToken
  let session = null
  if (typeof token === 'string' && token) {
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
})

export {
  createStaffAccount,
  deactivateStaffAccount,
  getStaffAccounts,
  refreshToken,
  signIn,
  signOut,
  updateStaffAccount,
}