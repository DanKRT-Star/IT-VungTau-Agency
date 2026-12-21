import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import { StatusCodes } from 'http-status-codes'
import User from '#models/User.js'
import Session from '#models/Session.js'
import Customer from '#models/Customer.js'
import Project from '#models/Project.js'
import StaffPresence from '#models/StaffPresence.js'
import OtpChallenge from '#models/OtpChallenge.js'
import { sendLoginOtpEmail } from '#services/emailService.js'
import { fail, send, noContent } from '#utils/response.js'
import { getAuditChanges, recordAuditLog } from '#utils/auditLogger.js'
import { closeOpenPresence } from '#utils/staffPresence.js'
import {
  REFRESH_GRACE_MS,
  REFRESH_TOKEN_TTL,
  generateRefreshToken,
  nextSessionExpiry,
  hashRefreshToken,
  sessionTokenFilter,
} from '#utils/refreshToken.js'
import {
  STAFF_ROLES,
  ACCESS_TOKEN_TTL,
  BCRYPT_COST,
  MAX_PASSWORD_BYTES,
  MIN_PASSWORD_LENGTH,
} from '#utils/constants.js'
import {
  ROLE_PRESETS,
  canGrantPermissions,
  canManageUser,
  getEffectivePermissions,
  getPresetPermissions,
  hasPermission,
  normalizePermissions,
} from '#utils/permissions.js'
import { revokeSessions } from '#utils/sessions.js'
import {
  OTP_LENGTH,
  OTP_TTL_MS,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_MAX_RESENDS,
  generateOtp,
  generateChallengeToken,
  hashChallengeToken,
  hashOtp,
  verifyOtpHash,
  maskEmail,
  isOtpEnabled,
} from '#utils/otp.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import {
  buildPaginationMeta,
  buildSearchRegex,
  getAsString,
  parsePagination,
  readSearchQuery,
} from '#utils/pagination.js'
import logger from '#utils/logger.js'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Hash giả để vẫn chạy bcrypt khi không tìm thấy tài khoản, tránh lộ username có tồn tại qua thời gian phản hồi
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('khong-phai-mat-khau-that', BCRYPT_COST)

const resolveSameSite = () => {
  const value = String(process.env.REFRESH_COOKIE_SAMESITE ?? '').toLowerCase()
  return ['lax', 'strict', 'none'].includes(value) ? value : 'none'
}

const getRefreshCookieOptions = () => {
  const isProd = process.env.NODE_ENV === 'production'
  return {
    httpOnly: true,
    secure: isProd,
    // Mặc định 'none' ở production để không phá cấu hình hiện tại. Nếu FE luôn gọi API cùng domain
    // (qua Vercel rewrite) thì đặt REFRESH_COOKIE_SAMESITE=lax (hoặc strict) để giảm rủi ro CSRF.
    sameSite: isProd ? resolveSameSite() : 'lax',
    maxAge: REFRESH_TOKEN_TTL,
  }
}

const signAccessToken = (user, sessionId) =>
  jwt.sign(
    { userId: user._id, role: user.role, sid: String(sessionId) },
    process.env.ACCESS_TOKEN_SECRET,
    { expiresIn: ACCESS_TOKEN_TTL, algorithm: 'HS256' }
  )

const toPublicUser = (user) => ({
  _id: user._id,
  username: user.username,
  email: user.email,
  displayName: user.displayName,
  role: user.role,
  permissions: getEffectivePermissions(user),
  isActive: user.isActive,
})

const toStaffUser = (user) => ({
  ...toPublicUser(user),
  phone: user.phone || '',
  createdAt: user.createdAt,
})

const countManagedProjects = (userId) =>
  Project.countDocuments({ leadId: userId, archivedAt: null })

const countAssignedCustomers = (userId) => Customer.countDocuments({ supportStaffIds: userId })

const STAFF_ROLE_SEARCH_LABELS = Object.fromEntries(
  STAFF_ROLES.map((role) => [role, ROLE_PRESETS[role].label])
)

const ROLE_ERROR_MESSAGE = 'Vai trò không hợp lệ.'
const SELF_CHANGE_MESSAGE = 'Bạn không thể tự thay đổi vai trò, quyền hoặc vô hiệu hóa chính mình.'
const HIGHER_PRIVILEGE_MESSAGE = 'Bạn không thể thao tác trên tài khoản có quyền cao hơn mình.'
const grantDeniedMessage = (missing) =>
  `Bạn không thể cấp quyền mà chính mình không có: ${missing.join(', ')}.`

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

  const isAdmin = hasPermission(req.user, 'staff.manage')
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
    .select('_id username email displayName phone role permissions isActive createdAt')
    .sort({ createdAt: -1, _id: -1 })
  if (!paging.all) listQuery.skip(paging.skip).limit(paging.pageSize)

  const [users, total] = await Promise.all([
    listQuery.lean(),
    User.countDocuments(filter),
  ])

  return send(res, {
    users: users.map(isAdmin ? toStaffUser : toPublicUser),
    pagination: buildPaginationMeta(paging, total),
  })
})

const createStaffAccount = asyncHandler(async (req, res) => {
  const { username, password, email, displayName, role = 'dev', phone, permissions } = req.body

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
    return fail(res, StatusCodes.BAD_REQUEST, ROLE_ERROR_MESSAGE)
  }

  // Không gửi `permissions` thì dùng quyền mặc định của mẫu role; gửi lên thì lấy đúng danh sách đã tick
  let grantedPermissions = getPresetPermissions(normalizedRole)
  if (permissions !== undefined) {
    const parsed = normalizePermissions(permissions)
    if (parsed.error) return fail(res, StatusCodes.BAD_REQUEST, parsed.error)
    grantedPermissions = parsed.permissions
  }
  const grant = canGrantPermissions(req.user, grantedPermissions)
  if (!grant.ok) return fail(res, StatusCodes.FORBIDDEN, grantDeniedMessage(grant.missing))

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
    permissions: grantedPermissions,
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
      permissions: created.permissions,
    },
  })

  return send(res, {
    message: 'Tạo tài khoản nội bộ thành công.',
    user: toPublicUser(created),
  }, StatusCodes.CREATED)
})

const updateStaffAccount = asyncHandler(async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
  const allowedFields = ['displayName', 'email', 'phone', 'role', 'permissions', 'isActive']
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
      return fail(res, StatusCodes.BAD_REQUEST, ROLE_ERROR_MESSAGE)
    }
    const role = body.role.trim().toLowerCase()
    if (!STAFF_ROLES.includes(role)) {
      return fail(res, StatusCodes.BAD_REQUEST, ROLE_ERROR_MESSAGE)
    }
    set.role = role
  }
  if (Object.hasOwn(body, 'permissions')) {
    const parsed = normalizePermissions(body.permissions)
    if (parsed.error) return fail(res, StatusCodes.BAD_REQUEST, parsed.error)
    set.permissions = parsed.permissions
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

  // Chống leo thang đặc quyền: không tự đổi quyền của mình, không sửa người có quyền cao hơn, không cấp quyền mình không có
  const isSelf = String(user._id) === String(req.user._id)
  if (isSelf && (set.role || set.permissions || set.isActive === false)) {
    return fail(res, StatusCodes.FORBIDDEN, SELF_CHANGE_MESSAGE)
  }
  if (!canManageUser(req.user, user)) {
    return fail(res, StatusCodes.FORBIDDEN, HIGHER_PRIVILEGE_MESSAGE)
  }
  if (set.permissions) {
    const grant = canGrantPermissions(req.user, set.permissions)
    if (!grant.ok) return fail(res, StatusCodes.FORBIDDEN, grantDeniedMessage(grant.missing))
  }
  // Gỡ quyền làm Lead của người đang phụ trách dự án sẽ để dự án mồ côi: chặn giống việc đổi role PM
  if (set.permissions && hasPermission(user, 'project.lead') && !set.permissions.includes('project.lead')) {
    const managedCount = await countManagedProjects(user._id)
    if (managedCount > 0) {
      return fail(
        res,
        StatusCodes.CONFLICT,
        `Không thể gỡ quyền làm Lead: tài khoản này đang phụ trách ${managedCount} dự án. Hãy chuyển người phụ trách sang người khác trước.`
      )
    }
  }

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

  // PM / kinh doanh đang được gán phụ trách khách hàng thì không đổi sang vai trò khác (khách hàng sẽ thiếu người phụ trách)
  if (set.role && set.role !== user.role && ['pm', 'sales'].includes(user.role)) {
    const assignedCount = await countAssignedCustomers(user._id)
    if (assignedCount > 0) {
      return fail(
        res,
        StatusCodes.CONFLICT,
        `Không thể đổi vai trò: nhân viên này đang phụ trách ${assignedCount} khách hàng. Hãy chuyển khách hàng sang người khác trước.`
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

  return send(res, {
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
  if (String(user._id) === String(req.user._id)) {
    return fail(res, StatusCodes.FORBIDDEN, SELF_CHANGE_MESSAGE)
  }
  if (!canManageUser(req.user, user)) {
    return fail(res, StatusCodes.FORBIDDEN, HIGHER_PRIVILEGE_MESSAGE)
  }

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

  return send(res, {
    message:
      managedProjectCount > 0
        ? `Đã vô hiệu hóa tài khoản. Lưu ý: PM này còn phụ trách ${managedProjectCount} dự án, hãy chuyển người phụ trách sang PM khác.`
        : 'Đã vô hiệu hóa tài khoản.',
    managedProjectCount,
    user: toStaffUser(user),
  })
})

// Tạo phiên đăng nhập thật (session + refresh cookie + access token). Chỉ gọi khi đã qua đủ bước xác thực.
const completeSignIn = async (req, res, user, { twoFactor = false } = {}) => {
  const newRefreshToken = generateRefreshToken()
  const authSession = await Session.create({
    userId: user._id,
    refreshToken: hashRefreshToken(newRefreshToken),
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL),
  })
  const accessToken = signAccessToken(user, authSession._id)

  if (hasPermission(user, 'presence.track')) {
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
    details: { username: user.username, role: user.role, twoFactor },
  })

  res.cookie('refreshToken', newRefreshToken, getRefreshCookieOptions())

  return send(res, {
    message: `Chào mừng ${user.displayName} đã đăng nhập!`,
    accessToken,
    user: toPublicUser(user),
  })}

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

  // Mật khẩu đúng -> chưa cấp phiên, gửi OTP qua email và chờ bước xác thực thứ 2
  if (!isOtpEnabled()) return completeSignIn(req, res, user)

  // Mỗi tài khoản chỉ giữ 1 challenge đang chờ
  await OtpChallenge.deleteMany({ userId: user._id })

  const otp = generateOtp()
  const challengeToken = generateChallengeToken()
  const tokenHash = hashChallengeToken(challengeToken)
  const now = Date.now()
  const challenge = await OtpChallenge.create({
    userId: user._id,
    tokenHash,
    otpHash: hashOtp(otp, tokenHash),
    expiresAt: new Date(now + OTP_TTL_MS),
    resendAvailableAt: new Date(now + OTP_RESEND_COOLDOWN_MS),
  })

  try {
    await sendLoginOtpEmail({
      to: user.email,
      displayName: user.displayName,
      otp,
      ttlSeconds: OTP_TTL_MS / 1000,
    })
  } catch (error) {
    await OtpChallenge.deleteOne({ _id: challenge._id })
    logger.error('[OTP] Lỗi gửi mail:', error.message)
    return fail(res, StatusCodes.SERVICE_UNAVAILABLE, 'Không gửi được mã OTP. Vui lòng thử lại sau.')
  }

  await recordAuditLog({
    req,
    actorId: user._id,
    action: 'AUTH_LOGIN',
    targetType: 'User',
    targetId: user._id,
    targetName: user.displayName,
    summary: `Đã gửi mã OTP đăng nhập tới email của "${user.username}"`,
    details: { username: user.username, step: 'otp_sent' },
  })

  return send(res, {
    requiresOtp: true,
    message: 'Mã OTP đã được gửi tới email của bạn.',
    challengeToken,
    email: maskEmail(user.email),
    expiresInSeconds: OTP_TTL_MS / 1000,
    resendAfterSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
  })
})

const readOtp = (value) => String(value ?? '').trim()

const verifyOtp = asyncHandler(async (req, res) => {
  const { challengeToken } = req.body || {}
  const otp = readOtp(req.body?.otp)
  if (typeof challengeToken !== 'string' || !challengeToken) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Thiếu phiên xác thực. Vui lòng đăng nhập lại.')
  }
  if (!new RegExp(`^\\d{${OTP_LENGTH}}$`).test(otp)) {
    return fail(res, StatusCodes.BAD_REQUEST, `Mã OTP gồm ${OTP_LENGTH} chữ số.`)
  }

  const tokenHash = hashChallengeToken(challengeToken)
  const now = new Date()

  // Tăng số lần thử NGUYÊN TỬ trước khi so khớp: nhiều request song song cũng không vượt quá giới hạn
  const challenge = await OtpChallenge.findOneAndUpdate(
    { tokenHash, expiresAt: { $gt: now }, attempts: { $lt: OTP_MAX_ATTEMPTS } },
    { $inc: { attempts: 1 } },
    { returnDocument: 'after' }
  )

  if (!challenge) {
    const existing = await OtpChallenge.findOne({ tokenHash })
    if (!existing) {
      return fail(res, StatusCodes.NOT_FOUND, 'Phiên xác thực không còn hiệu lực. Vui lòng đăng nhập lại.')
    }
    if (existing.attempts >= OTP_MAX_ATTEMPTS) {
      await OtpChallenge.deleteOne({ _id: existing._id })
      return fail(
        res,
        StatusCodes.TOO_MANY_REQUESTS,
        'Bạn đã nhập sai quá nhiều lần. Vui lòng đăng nhập lại.'
      )
    }
    return fail(res, StatusCodes.GONE, 'Mã OTP đã hết hạn. Vui lòng bấm "Gửi lại mã".')
  }

  if (!verifyOtpHash(otp, tokenHash, challenge.otpHash)) {
    const remaining = OTP_MAX_ATTEMPTS - challenge.attempts
    await recordAuditLog({
      req,
      actorId: challenge.userId,
      action: 'AUTH_LOGIN',
      targetType: 'User',
      targetId: challenge.userId,
      outcome: 'failure',
      summary: 'Đăng nhập thất bại: nhập sai mã OTP',
      details: { step: 'otp_invalid', attempts: challenge.attempts },
    })
    if (remaining <= 0) {
      await OtpChallenge.deleteOne({ _id: challenge._id })
      return fail(
        res,
        StatusCodes.TOO_MANY_REQUESTS,
        'Bạn đã nhập sai quá nhiều lần. Vui lòng đăng nhập lại.'
      )
    }
    return fail(res, StatusCodes.UNAUTHORIZED, `Mã OTP không đúng. Còn ${remaining} lần thử.`)
  }

  // Dùng 1 lần: xóa nguyên tử, request song song nào xóa không được thì bị từ chối
  const consumed = await OtpChallenge.findOneAndDelete({ _id: challenge._id })
  if (!consumed) {
    return fail(res, StatusCodes.NOT_FOUND, 'Phiên xác thực không còn hiệu lực. Vui lòng đăng nhập lại.')
  }

  const user = await User.findById(challenge.userId)
  if (!user || !user.isActive) {
    return fail(res, StatusCodes.FORBIDDEN, 'Tài khoản đã bị khóa. Vui lòng liên hệ Admin.')
  }

  return completeSignIn(req, res, user, { twoFactor: true })
})

const resendOtp = asyncHandler(async (req, res) => {
  const { challengeToken } = req.body || {}
  if (typeof challengeToken !== 'string' || !challengeToken) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Thiếu phiên xác thực. Vui lòng đăng nhập lại.')
  }

  const tokenHash = hashChallengeToken(challengeToken)
  const now = Date.now()
  const otp = generateOtp()

  const challenge = await OtpChallenge.findOneAndUpdate(
    {
      tokenHash,
      attempts: { $lt: OTP_MAX_ATTEMPTS },
      resendCount: { $lt: OTP_MAX_RESENDS },
      resendAvailableAt: { $lte: new Date(now) },
    },
    {
      $set: {
        otpHash: hashOtp(otp, tokenHash),
        expiresAt: new Date(now + OTP_TTL_MS),
        resendAvailableAt: new Date(now + OTP_RESEND_COOLDOWN_MS),
      },
      $inc: { resendCount: 1 },
    },
    { returnDocument: 'after' }
  )

  if (!challenge) {
    const existing = await OtpChallenge.findOne({ tokenHash })
    if (!existing) {
      return fail(res, StatusCodes.NOT_FOUND, 'Phiên xác thực không còn hiệu lực. Vui lòng đăng nhập lại.')
    }
    if (existing.resendCount >= OTP_MAX_RESENDS || existing.attempts >= OTP_MAX_ATTEMPTS) {
      return fail(
        res,
        StatusCodes.TOO_MANY_REQUESTS,
        'Đã hết số lần gửi lại mã. Vui lòng đăng nhập lại.'
      )
    }
    const wait = Math.max(1, Math.ceil((existing.resendAvailableAt.getTime() - now) / 1000))
    return fail(res, StatusCodes.TOO_MANY_REQUESTS, `Vui lòng đợi ${wait} giây rồi gửi lại mã.`)
  }

  const user = await User.findById(challenge.userId).select('email displayName isActive')
  if (!user || !user.isActive) {
    await OtpChallenge.deleteOne({ _id: challenge._id })
    return fail(res, StatusCodes.FORBIDDEN, 'Tài khoản đã bị khóa. Vui lòng liên hệ Admin.')
  }

  try {
    await sendLoginOtpEmail({
      to: user.email,
      displayName: user.displayName,
      otp,
      ttlSeconds: OTP_TTL_MS / 1000,
    })
  } catch (error) {
    logger.error('[OTP] Lỗi gửi lại mail:', error.message)
    return fail(res, StatusCodes.SERVICE_UNAVAILABLE, 'Không gửi được mã OTP. Vui lòng thử lại sau.')
  }

  return send(res, {
    message: 'Đã gửi lại mã OTP.',
    expiresInSeconds: OTP_TTL_MS / 1000,
    resendAfterSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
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
      // Token đã được xoay từ lâu (quá thời gian ân hạn) mà vẫn bị gửi lại: coi như token bị đánh cắp / dùng lại,
      // thu hồi cả phiên để cả người giữ token cũ lẫn token mới đều phải đăng nhập lại.
      const reused = await Session.findOne({ previousRefreshToken: tokenHash }).select('_id').lean()
      if (reused) {
        await revokeSessions({ _id: reused._id })
        res.clearCookie('refreshToken', getRefreshCookieOptions())
        return fail(res, StatusCodes.FORBIDDEN, 'Phiên đăng nhập không còn an toàn, vui lòng đăng nhập lại')
      }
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
          expiresAt: nextSessionExpiry(session.createdAt, now),
        },
      }
    )
    if (rotated) {
      res.cookie('refreshToken', nextToken, getRefreshCookieOptions())
    } else if (!(await Session.exists({ _id: session._id, previousRefreshToken: tokenHash }))) {
      return fail(res, StatusCodes.FORBIDDEN, 'Refresh token không hợp lệ')
    }
  }

  return send(res, {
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

  return noContent(res)
})

// POST /auth/users/:id/password   body: { newPassword }
// Admin (hoặc người có staff.reset_password) đặt lại mật khẩu cho nhân sự, không cần mật khẩu cũ.
// Tự đổi mật khẩu của mình thì dùng /auth/change-password (có xác minh mật khẩu hiện tại).
const resetStaffPassword = asyncHandler(async (req, res) => {
  const { newPassword } = req.body ?? {}
  if (typeof newPassword !== 'string' || !newPassword) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng nhập mật khẩu mới.')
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

  const user = await User.findOne({ _id: req.params.id, role: { $in: STAFF_ROLES } })
  if (!user) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy tài khoản nhân sự.')
  if (String(user._id) === String(req.user._id)) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      'Hãy dùng chức năng đổi mật khẩu cá nhân để đổi mật khẩu của chính bạn.'
    )
  }
  if (!canManageUser(req.user, user)) {
    return fail(res, StatusCodes.FORBIDDEN, HIGHER_PRIVILEGE_MESSAGE)
  }

  user.hashedPassword = await bcrypt.hash(newPassword, BCRYPT_COST)
  await user.save()

  // Mật khẩu cũ coi như đã lộ / bị quên: đăng xuất mọi thiết bị (đóng presence từng phiên)
  // và hủy các lượt OTP đang chờ được tạo bằng mật khẩu cũ.
  const revokedSessions = await revokeSessions({ userId: user._id })
  await OtpChallenge.deleteMany({ userId: user._id })

  // Tuyệt đối không ghi mật khẩu (kể cả đã băm) vào audit log
  await recordAuditLog({
    req,
    actorId: req.user._id,
    action: 'USER_RESET_PASSWORD',
    targetType: 'User',
    targetId: user._id,
    targetName: user.displayName,
    summary: `Đặt lại mật khẩu tài khoản "${user.username}"`,
    details: { username: user.username, revokedSessions },
  })

  return send(res, {
    message: 'Đã đặt lại mật khẩu. Nhân sự này cần đăng nhập lại bằng mật khẩu mới.',
    revokedSessions,
  })
})

export {
  createStaffAccount,
  deactivateStaffAccount,
  resetStaffPassword,
  getStaffAccounts,
  refreshToken,
  resendOtp,
  signIn,
  signOut,
  updateStaffAccount,
  verifyOtp,
}