import bcrypt from 'bcrypt'
import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Customer from '#models/Customer.js'
import OtpChallenge from '#models/OtpChallenge.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { BCRYPT_COST, MAX_PASSWORD_BYTES, MIN_PASSWORD_LENGTH } from '#utils/constants.js'
import { getCustomerScope } from '#domain/customerAccess.js'
import { fail, ok } from '#utils/response.js'
import { principalTypeFilter, revokeSessions } from '#utils/sessions.js'

const SUPPORT_FIELD = 'supportStaffIds'
const SUPPORT_POPULATE = 'displayName username role phone email'
const USERNAME_PATTERN = /^[a-z0-9._-]{3,60}$/

const validatePasswordValue = (password, label = 'Mật khẩu') => {
  if (typeof password !== 'string' || !password) {
    return `Vui lòng nhập ${label.toLowerCase()}.`
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `${label} phải có ít nhất ${MIN_PASSWORD_LENGTH} ký tự.`
  }
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    return `${label} quá dài.`
  }
  return null
}

const loadSafeCustomer = (id) =>
  Customer.findById(id).populate(SUPPORT_FIELD, SUPPORT_POPULATE)

const revokeCustomerPortalAuth = async (customerId) => {
  const filter = { userId: customerId, ...principalTypeFilter('customer') }
  const revokedSessions = await revokeSessions(filter)
  await OtpChallenge.deleteMany(filter)
  return revokedSessions
}

// POST /api/v1/customers/:id/portal-account
export const grantCustomerPortalAccount = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng')
  }

  const customer = await Customer.findOne({
    _id: req.params.id,
    ...getCustomerScope(req.user),
  }).select('+hashedPassword')
  if (!customer) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng')
  }
  if (customer.username) {
    return fail(res, StatusCodes.CONFLICT, 'Khách hàng này đã được cấp tài khoản cổng khách hàng.')
  }

  const { username, password } = req.body ?? {}
  if (typeof username !== 'string' || !username.trim()) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng nhập tên đăng nhập cho khách hàng.')
  }
  const normalizedUsername = username.trim().toLowerCase()
  if (!USERNAME_PATTERN.test(normalizedUsername)) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      'Tên đăng nhập dài 3–60 ký tự, chỉ gồm chữ thường, số, dấu chấm, gạch dưới hoặc gạch ngang.'
    )
  }

  const passwordError = validatePasswordValue(password, 'Mật khẩu')
  if (passwordError) return fail(res, StatusCodes.BAD_REQUEST, passwordError)

  if (await Customer.exists({ username: normalizedUsername, _id: { $ne: customer._id } })) {
    return fail(res, StatusCodes.CONFLICT, 'Tên đăng nhập đã tồn tại.')
  }

  customer.username = normalizedUsername
  customer.hashedPassword = await bcrypt.hash(password, BCRYPT_COST)
  customer.portalEnabled = true
  customer.mustChangePassword = true

  try {
    await customer.save()
  } catch (error) {
    if (error.code === 11000) {
      return fail(res, StatusCodes.CONFLICT, 'Tên đăng nhập đã tồn tại.')
    }
    throw error
  }

  await recordAuditLog({
    req,
    action: 'CUSTOMER_PORTAL_GRANT',
    targetType: 'Customer',
    targetId: customer._id,
    targetName: customer.fullName,
    summary: `Cấp tài khoản cổng khách hàng "${customer.username}" cho "${customer.fullName}"`,
    details: { username: customer.username, portalEnabled: true },
  })

  const safeCustomer = await loadSafeCustomer(customer._id)
  return ok(res, safeCustomer, StatusCodes.CREATED)
})

// POST /api/v1/customers/:id/portal-account/password
export const resetCustomerPortalPassword = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng')
  }

  const passwordError = validatePasswordValue(req.body?.newPassword, 'Mật khẩu mới')
  if (passwordError) return fail(res, StatusCodes.BAD_REQUEST, passwordError)

  const customer = await Customer.findOne({
    _id: req.params.id,
    ...getCustomerScope(req.user),
  }).select('+hashedPassword')
  if (!customer) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng')
  }
  if (!customer.username || !customer.hashedPassword) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Khách hàng chưa có tài khoản cổng khách hàng.')
  }

  customer.hashedPassword = await bcrypt.hash(req.body.newPassword, BCRYPT_COST)
  customer.mustChangePassword = true
  await customer.save()

  const revokedSessions = await revokeCustomerPortalAuth(customer._id)

  await recordAuditLog({
    req,
    action: 'CUSTOMER_PORTAL_RESET_PASSWORD',
    targetType: 'Customer',
    targetId: customer._id,
    targetName: customer.fullName,
    summary: `Đặt lại mật khẩu cổng khách hàng "${customer.username}"`,
    details: { username: customer.username, revokedSessions },
  })

  const safeCustomer = await loadSafeCustomer(customer._id)
  return ok(res, {
    customer: safeCustomer,
    revokedSessions,
    message: 'Đã đặt lại mật khẩu tài khoản cổng khách hàng.',
  })
})

// PATCH /api/v1/customers/:id/portal-account   body: { portalEnabled }
export const updateCustomerPortalAccountStatus = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng')
  }

  const { portalEnabled } = req.body ?? {}
  if (typeof portalEnabled !== 'boolean') {
    return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái tài khoản không hợp lệ.')
  }

  const customer = await Customer.findOne({
    _id: req.params.id,
    ...getCustomerScope(req.user),
  }).select('+hashedPassword')
  if (!customer) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng')
  }
  if (!customer.username || !customer.hashedPassword) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Khách hàng chưa có tài khoản cổng khách hàng.')
  }

  customer.portalEnabled = portalEnabled
  await customer.save()

  let revokedSessions = 0
  if (!portalEnabled) {
    revokedSessions = await revokeCustomerPortalAuth(customer._id)
  }

  await recordAuditLog({
    req,
    action: portalEnabled ? 'CUSTOMER_PORTAL_UNLOCK' : 'CUSTOMER_PORTAL_LOCK',
    targetType: 'Customer',
    targetId: customer._id,
    targetName: customer.fullName,
    summary: portalEnabled
      ? `Mở khóa tài khoản cổng khách hàng "${customer.username}"`
      : `Khóa tài khoản cổng khách hàng "${customer.username}"`,
    details: { username: customer.username, portalEnabled, revokedSessions },
  })

  const safeCustomer = await loadSafeCustomer(customer._id)
  return ok(res, {
    customer: safeCustomer,
    revokedSessions,
    message: portalEnabled
      ? 'Đã mở khóa tài khoản cổng khách hàng.'
      : 'Đã khóa tài khoản cổng khách hàng.',
  })
})
