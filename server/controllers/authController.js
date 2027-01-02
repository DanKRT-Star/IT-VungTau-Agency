import mongoose from 'mongoose'
import bcrypt from 'bcrypt'
import { StatusCodes } from 'http-status-codes'
import User from '#models/User.js'
import Customer from '#models/Customer.js'
import Project from '#models/Project.js'
import OtpChallenge from '#models/OtpChallenge.js'
import { fail, send } from '#utils/response.js'
import { getAuditChanges, recordAuditLog } from '#utils/auditLogger.js'
import {
  STAFF_ROLES,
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
} from '#domain/permissions.js'
import { getSupportStaffSlot } from '#domain/supportStaff.js'
import { principalTypeFilter, revokeSessions } from '#utils/sessions.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import {
  buildPaginationMeta,
  buildSearchRegex,
  getAsString,
  parsePagination,
  readSearchQuery,
} from '#utils/pagination.js'
import { createPrincipalAuthHandlers, toPublicUser } from '#services/principalAuthService.js'

const EMAIL_PATTERN = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/

const {
  signIn,
  verifyOtp,
  resendOtp,
  refreshToken,
  signOut,
} = createPrincipalAuthHandlers({
  Model: User,
  cookieName: 'refreshToken',
  principalType: 'user',
})

const toStaffUser = (user) => ({
  ...toPublicUser(user),
  phone: user.phone || '',
  createdAt: user.createdAt,
})

const toStaffOptionUser = (user) => ({
  _id: user._id,
  displayName: user.displayName,
  role: user.role,
  isActive: user.isActive,
  canBeLead: hasPermission(user, 'project.lead'),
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
      ...(isAdmin ? [{ username: regex }, { email: regex }, { phone: regex }] : []),
    ]
    const matchingRoles = STAFF_ROLES.filter(
      (role) => regex.test(role) || regex.test(STAFF_ROLE_SEARCH_LABELS[role])
    )
    if (matchingRoles.length > 0 && typeof roleFilter !== 'string') {
      orConditions.push({ role: { $in: matchingRoles } })
    }
    filter.$or = orConditions
  }

  const selectFields = isAdmin
    ? '_id username email displayName phone role permissions isActive twoFactorEnabled createdAt'
    : '_id displayName role permissions isActive'
  const listQuery = User.find(filter)
    .select(selectFields)
    .sort({ createdAt: -1, _id: -1 })
  if (!paging.all) listQuery.skip(paging.skip).limit(paging.pageSize)

  const [users, total] = await Promise.all([
    listQuery.lean(),
    User.countDocuments(filter),
  ])

  return send(res, {
    users: users.map(isAdmin ? toStaffUser : toStaffOptionUser),
    pagination: buildPaginationMeta(paging, total),
  })
})

const createStaffAccount = asyncHandler(async (req, res) => {
  const { username, password, email, displayName, role = 'dev', phone, permissions } = req.body ?? {}

  if (
    typeof username !== 'string' ||
    typeof password !== 'string' ||
    typeof email !== 'string' ||
    typeof displayName !== 'string' ||
    !username.trim() ||
    !password ||
    !email.trim() ||
    !displayName.trim()
  ) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng nhập đầy đủ thông tin bắt buộc.')
  }
  if (phone !== undefined && phone !== null && typeof phone !== 'string') {
    return fail(res, StatusCodes.BAD_REQUEST, 'Số điện thoại không hợp lệ.')
  }
  if (typeof role !== 'string') {
    return fail(res, StatusCodes.BAD_REQUEST, ROLE_ERROR_MESSAGE)
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      `Mật khẩu phải có ít nhất ${MIN_PASSWORD_LENGTH} ký tự.`
    )
  }
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Mật khẩu quá dài.')
  }
  if (!EMAIL_PATTERN.test(email.trim())) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Email không hợp lệ.')
  }

  const normalizedUsername = username.trim().toLowerCase()
  const normalizedEmail = email.trim().toLowerCase()
  const normalizedPhone = phone ? phone.trim() || undefined : undefined
  const normalizedRole = role.trim().toLowerCase()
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
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy tài khoản nhân sự.')
  }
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
  if (isSelf && set.email && set.email !== user.email) {
    return fail(
      res,
      StatusCodes.FORBIDDEN,
      'Không thể tự đổi email đăng nhập 2FA tại đây. Vui lòng nhờ quản trị viên khác thực hiện.'
    )
  }
  if (!canManageUser(req.user, user)) {
    return fail(res, StatusCodes.FORBIDDEN, HIGHER_PRIVILEGE_MESSAGE)
  }
  if (set.permissions) {
    const grant = canGrantPermissions(req.user, set.permissions)
    if (!grant.ok) return fail(res, StatusCodes.FORBIDDEN, grantDeniedMessage(grant.missing))
  }
  // Kiểm tra dựa trên quyền thực tế (và mẫu role nếu tài khoản cũ chưa có mảng permissions):
  // - Gỡ project.lead khi đang phụ trách dự án sẽ làm dự án mồ côi.
  // - Gỡ quyền hoặc đổi nhóm phụ trách ('pm' <-> 'sales') khi đang phụ trách khách hàng sẽ làm sai cặp phụ trách.
  const nextPermissionHolder = {
    role: set.role ?? user.role,
    permissions: set.permissions ?? user.permissions,
    isActive: true,
  }
  const losesProjectLead =
    hasPermission(user, 'project.lead') && !hasPermission(nextPermissionHolder, 'project.lead')
  if (losesProjectLead) {
    const managedCount = await countManagedProjects(user._id)
    if (managedCount > 0) {
      return fail(
        res,
        StatusCodes.CONFLICT,
        `Không thể gỡ quyền làm Lead: tài khoản này đang phụ trách ${managedCount} dự án. Hãy chuyển người phụ trách sang người khác trước.`
      )
    }
  }

  const prevSupportSlot = getSupportStaffSlot({ ...user.toObject(), isActive: true })
  const nextSupportSlot = getSupportStaffSlot(nextPermissionHolder)
  if (prevSupportSlot && nextSupportSlot !== prevSupportSlot) {
    const assignedCount = await countAssignedCustomers(user._id)
    if (assignedCount > 0) {
      const reason =
        nextSupportSlot === null
          ? 'Không thể gỡ quyền phụ trách khách hàng'
          : 'Không thể thay đổi quyền làm đổi nhóm phụ trách khách hàng'
      return fail(
        res,
        StatusCodes.CONFLICT,
        `${reason}: nhân viên này đang phụ trách ${assignedCount} khách hàng. Hãy chuyển khách hàng sang người khác trước.`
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

  const prevPerms = [...getEffectivePermissions(user)].sort().join(',')
  const nextPerms = [...getEffectivePermissions(updated)].sort().join(',')
  const emailChanged = updated.email !== user.email
  const accessChanged = updated.role !== user.role || prevPerms !== nextPerms || emailChanged

  let managedProjectCount = 0
  if (!updated.isActive) {
    if (user.isActive && hasPermission(user, 'project.lead')) {
      managedProjectCount = await countManagedProjects(updated._id)
    }
    await revokeSessions({ userId: user._id, ...principalTypeFilter('user') })
    await OtpChallenge.deleteMany({ userId: user._id, ...principalTypeFilter('user') })
  } else if (accessChanged) {
    // Thu hồi phiên cũ, OTP đang chờ (nếu đổi email) và ngắt Socket.io ngay khi đổi vai trò/quyền/email 2FA
    await revokeSessions({ userId: user._id, ...principalTypeFilter('user') })
    if (emailChanged) {
      await OtpChallenge.deleteMany({ userId: user._id, ...principalTypeFilter('user') })
    }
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
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy tài khoản nhân sự.')
  }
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
    if (hasPermission(user, 'project.lead')) managedProjectCount = await countManagedProjects(user._id)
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
  await revokeSessions({ userId: user._id, ...principalTypeFilter('user') })
  await OtpChallenge.deleteMany({ userId: user._id, ...principalTypeFilter('user') })

  return send(res, {
    message:
      managedProjectCount > 0
        ? `Đã vô hiệu hóa tài khoản. Lưu ý: PM này còn phụ trách ${managedProjectCount} dự án, hãy chuyển người phụ trách sang PM khác.`
        : 'Đã vô hiệu hóa tài khoản.',
    managedProjectCount,
    user: toStaffUser(user),
  })
})

// POST /auth/users/:id/password   body: { newPassword }
// Admin (hoặc người có staff.reset_password) đặt lại mật khẩu cho nhân sự, không cần mật khẩu cũ.
const resetStaffPassword = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy tài khoản nhân sự.')
  }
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

  const revokedSessions = await revokeSessions({
    userId: user._id,
    ...principalTypeFilter('user'),
  })
  await OtpChallenge.deleteMany({ userId: user._id, ...principalTypeFilter('user') })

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
