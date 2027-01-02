import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import { StatusCodes } from 'http-status-codes'
import Session from '#models/Session.js'
import StaffPresence from '#models/StaffPresence.js'
import OtpChallenge from '#models/OtpChallenge.js'
import { sendLoginOtpEmail } from '#services/emailService.js'
import { fail, noContent, okMessage, send } from '#utils/response.js'
import { recordAuditLog } from '#utils/auditLogger.js'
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
  ACCESS_TOKEN_TTL,
  BCRYPT_COST,
  MAX_PASSWORD_BYTES,
  MIN_PASSWORD_LENGTH,
} from '#utils/constants.js'
import { getEffectivePermissions, hasPermission } from '#domain/permissions.js'
import { principalTypeFilter, revokeSessions } from '#utils/sessions.js'
import { disconnectSessions } from '#modules/realtime/socketHub.js'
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
import {
  clearOtpVerifyAccountFailures,
  consumeOtpIssueLimit,
  isOtpVerifyAccountBlocked,
  recordOtpVerifyAccountFailure,
} from '#middlewares/rateLimiter.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import logger from '#utils/logger.js'
import { toPortalCustomer } from '#modules/portal/portalDto.js'

// Hash giả để vẫn chạy bcrypt khi không tìm thấy tài khoản, tránh lộ username có tồn tại qua thời gian phản hồi
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('khong-phai-mat-khau-that', BCRYPT_COST)

const resolveSameSite = () => {
  const value = String(process.env.REFRESH_COOKIE_SAMESITE ?? '').toLowerCase()
  return ['lax', 'strict', 'none'].includes(value) ? value : 'none'
}

export const getRefreshCookieOptions = () => {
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

export const toPublicUser = (user) => ({
  _id: user._id,
  username: user.username,
  email: user.email,
  displayName: user.displayName,
  role: user.role,
  permissions: getEffectivePermissions(user),
  isActive: user.isActive,
  twoFactorEnabled: user.twoFactorEnabled !== false,
})

export const signPrincipalAccessToken = (account, sessionId, principalType) => {
  if (principalType === 'customer') {
    return jwt.sign(
      { customerId: account._id, sid: String(sessionId), typ: 'customer' },
      process.env.ACCESS_TOKEN_SECRET,
      { expiresIn: ACCESS_TOKEN_TTL, algorithm: 'HS256' }
    )
  }
  return jwt.sign(
    { userId: account._id, role: account.role, sid: String(sessionId), typ: 'user' },
    process.env.ACCESS_TOKEN_SECRET,
    { expiresIn: ACCESS_TOKEN_TTL, algorithm: 'HS256' }
  )
}

const isAccountActive = (account, principalType) =>
  principalType === 'customer' ? Boolean(account?.portalEnabled) : Boolean(account?.isActive)

const getAccountDisplayName = (account, principalType) =>
  principalType === 'customer' ? account.fullName : account.displayName

const readOtp = (value) => String(value ?? '').trim()

const loadAccountByUsername = (Model, username, principalType) => {
  const query = Model.findOne({ username }).select('+hashedPassword')
  if (principalType === 'customer') {
    return query.populate('supportStaffIds', 'displayName role phone email permissions isActive')
  }
  return query
}

const loadAccountById = (Model, id, principalType, { withPassword = false } = {}) => {
  const query = Model.findById(id).select(withPassword ? '+hashedPassword' : '-hashedPassword')
  if (principalType === 'customer') {
    query.populate('supportStaffIds', 'displayName role phone email permissions isActive')
  }
  return query
}

// Tách luồng đăng nhập / OTP / refresh / đăng xuất / đổi mật khẩu dùng chung cho cả nhân sự ('user')
// và khách hàng ('customer') với Model, cookieName và principalType tách biệt.
export const createPrincipalAuthHandlers = ({ Model, cookieName, principalType }) => {
  const isCustomer = principalType === 'customer'
  const targetType = isCustomer ? 'Customer' : 'User'
  const typeFilter = principalTypeFilter(principalType)

  const completeSignIn = async (req, res, account, { twoFactor = false } = {}) => {
    const newRefreshToken = generateRefreshToken()
    const authSession = await Session.create({
      userId: account._id,
      principalType,
      refreshToken: hashRefreshToken(newRefreshToken),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL),
    })
    const accessToken = signPrincipalAccessToken(account, authSession._id, principalType)

    if (isCustomer) {
      const now = new Date()
      await Model.updateOne({ _id: account._id }, { $set: { lastLoginAt: now } })
      account.lastLoginAt = now
    } else if (hasPermission(account, 'presence.track')) {
      const now = new Date()
      await StaffPresence.create({
        userId: account._id,
        authSessionId: authSession._id,
        startedAt: now,
        lastActivityAt: now,
      })
    }

    const displayName = getAccountDisplayName(account, principalType)
    await recordAuditLog({
      req,
      actorId: isCustomer ? null : account._id,
      action: 'AUTH_LOGIN',
      targetType,
      targetId: account._id,
      targetName: displayName,
      summary: `Đăng nhập thành công với tài khoản "${account.username}"`,
      details: {
        principalType,
        ...(isCustomer ? { customerId: account._id } : { role: account.role }),
        username: account.username,
        twoFactor,
      },
    })

    res.cookie(cookieName, newRefreshToken, getRefreshCookieOptions())

    if (isCustomer) {
      return send(res, {
        message: `Chào mừng ${displayName} đã đăng nhập!`,
        accessToken,
        customer: toPortalCustomer(account),
      })
    }

    return send(res, {
      message: `Chào mừng ${displayName} đã đăng nhập!`,
      accessToken,
      user: toPublicUser(account),
    })
  }

  const signIn = asyncHandler(async (req, res) => {
    const { username, password } = req.body
    if (!username || !password) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng nhập đầy đủ thông tin.')
    }
    if (Buffer.byteLength(String(password), 'utf8') > MAX_PASSWORD_BYTES) {
      return fail(res, StatusCodes.UNAUTHORIZED, 'Tên đăng nhập hoặc mật khẩu không đúng.')
    }

    const normalizedUsername = String(username).trim().toLowerCase()
    const account = await loadAccountByUsername(Model, normalizedUsername, principalType)
    if (!account || !account.hashedPassword) {
      await bcrypt.compare(String(password), DUMMY_PASSWORD_HASH)
      await recordAuditLog({
        req,
        action: 'AUTH_LOGIN',
        targetType,
        targetName: normalizedUsername,
        outcome: 'failure',
        summary: 'Đăng nhập thất bại: không tìm thấy tài khoản',
        details: { principalType, username: normalizedUsername },
      })
      return fail(res, StatusCodes.UNAUTHORIZED, 'Tên đăng nhập hoặc mật khẩu không đúng.')
    }

    const passwordCorrect = await bcrypt.compare(String(password), account.hashedPassword)
    if (!passwordCorrect) {
      await recordAuditLog({
        req,
        actorId: isCustomer ? null : account._id,
        action: 'AUTH_LOGIN',
        targetType,
        targetId: account._id,
        targetName: getAccountDisplayName(account, principalType),
        outcome: 'failure',
        summary: 'Đăng nhập thất bại: mật khẩu không đúng',
        details: { principalType, username: account.username },
      })
      return fail(res, StatusCodes.UNAUTHORIZED, 'Tên đăng nhập hoặc mật khẩu không đúng.')
    }

    if (!isAccountActive(account, principalType)) {
      await recordAuditLog({
        req,
        actorId: isCustomer ? null : account._id,
        action: 'AUTH_LOGIN',
        targetType,
        targetId: account._id,
        targetName: getAccountDisplayName(account, principalType),
        outcome: 'failure',
        summary: 'Đăng nhập bị từ chối: tài khoản đã bị khóa',
        details: { principalType, username: account.username },
      })
      return fail(res, StatusCodes.FORBIDDEN, 'Tài khoản đã bị khóa. Vui lòng liên hệ Admin.')
    }

    if (!isOtpEnabled() || account.twoFactorEnabled === false) {
      return completeSignIn(req, res, account)
    }

    const now = Date.now()
    const existingChallenge = await OtpChallenge.findOne({
      userId: account._id,
      ...typeFilter,
    })
      .sort({ createdAt: -1 })
      .lean()
    if (existingChallenge && existingChallenge.resendAvailableAt.getTime() > now) {
      const wait = Math.max(
        1,
        Math.ceil((existingChallenge.resendAvailableAt.getTime() - now) / 1000)
      )
      return fail(
        res,
        StatusCodes.TOO_MANY_REQUESTS,
        `Vui lòng đợi ${wait} giây trước khi yêu cầu mã OTP mới.`
      )
    }

    const issueLimit = consumeOtpIssueLimit({
      principalType,
      userId: account._id,
      ip: req.ip,
      cooldownMs: OTP_RESEND_COOLDOWN_MS,
      now,
    })
    if (!issueLimit.ok) {
      return fail(
        res,
        StatusCodes.TOO_MANY_REQUESTS,
        issueLimit.reason === 'cooldown'
          ? `Vui lòng đợi ${issueLimit.retryAfterSeconds} giây trước khi yêu cầu mã OTP mới.`
          : 'Yêu cầu mã OTP quá nhiều lần. Vui lòng thử lại sau 15 phút.'
      )
    }

    if (existingChallenge) {
      const claimed = await OtpChallenge.findOneAndDelete({
        _id: existingChallenge._id,
        resendAvailableAt: { $lte: new Date(now) },
      })
      if (!claimed) {
        issueLimit.refund()
        return fail(
          res,
          StatusCodes.TOO_MANY_REQUESTS,
          'Vui lòng đợi trước khi yêu cầu mã OTP mới.'
        )
      }
    }

    await OtpChallenge.deleteMany({ userId: account._id, ...typeFilter })

    const otp = generateOtp()
    const challengeToken = generateChallengeToken()
    const tokenHash = hashChallengeToken(challengeToken)
    const challenge = await OtpChallenge.create({
      userId: account._id,
      principalType,
      tokenHash,
      otpHash: hashOtp(otp, tokenHash),
      expiresAt: new Date(now + OTP_TTL_MS),
      resendAvailableAt: new Date(now + OTP_RESEND_COOLDOWN_MS),
    })

    const displayName = getAccountDisplayName(account, principalType)
    try {
      await sendLoginOtpEmail({
        to: account.email,
        displayName,
        otp,
        ttlSeconds: OTP_TTL_MS / 1000,
      })
    } catch (error) {
      issueLimit.refund()
      await OtpChallenge.deleteOne({ _id: challenge._id })
      logger.error('[OTP] Lỗi gửi mail:', error.message)
      return fail(res, StatusCodes.SERVICE_UNAVAILABLE, 'Không gửi được mã OTP. Vui lòng thử lại sau.')
    }

    await recordAuditLog({
      req,
      actorId: isCustomer ? null : account._id,
      action: 'AUTH_LOGIN',
      targetType,
      targetId: account._id,
      targetName: displayName,
      summary: `Đã gửi mã OTP đăng nhập tới email của "${account.username}"`,
      details: { principalType, username: account.username, step: 'otp_sent' },
    })

    return send(res, {
      requiresOtp: true,
      message: 'Mã OTP đã được gửi tới email của bạn.',
      challengeToken,
      email: maskEmail(account.email),
      expiresInSeconds: OTP_TTL_MS / 1000,
      resendAfterSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
    })
  })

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

    const precheck = await OtpChallenge.findOne({ tokenHash, ...typeFilter })
      .select('userId')
      .lean()
    if (precheck && isOtpVerifyAccountBlocked(principalType, precheck.userId, now.getTime())) {
      await OtpChallenge.deleteOne({ _id: precheck._id })
      return fail(
        res,
        StatusCodes.TOO_MANY_REQUESTS,
        'Bạn đã nhập sai mã OTP quá nhiều lần. Vui lòng thử lại sau 15 phút.'
      )
    }

    const challenge = await OtpChallenge.findOneAndUpdate(
      { tokenHash, ...typeFilter, expiresAt: { $gt: now }, attempts: { $lt: OTP_MAX_ATTEMPTS } },
      { $inc: { attempts: 1 } },
      { returnDocument: 'after' }
    )

    if (!challenge) {
      const existing = await OtpChallenge.findOne({ tokenHash, ...typeFilter })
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
      recordOtpVerifyAccountFailure(principalType, challenge.userId, now.getTime())
      const remaining = OTP_MAX_ATTEMPTS - challenge.attempts
      await recordAuditLog({
        req,
        actorId: isCustomer ? null : challenge.userId,
        action: 'AUTH_LOGIN',
        targetType,
        targetId: challenge.userId,
        outcome: 'failure',
        summary: 'Đăng nhập thất bại: nhập sai mã OTP',
        details: { principalType, step: 'otp_invalid', attempts: challenge.attempts },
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

    const consumed = await OtpChallenge.findOneAndDelete({ _id: challenge._id, ...typeFilter })
    if (!consumed) {
      return fail(res, StatusCodes.NOT_FOUND, 'Phiên xác thực không còn hiệu lực. Vui lòng đăng nhập lại.')
    }

    clearOtpVerifyAccountFailures(principalType, challenge.userId)

    const account = await loadAccountById(Model, challenge.userId, principalType)
    if (!account || !isAccountActive(account, principalType)) {
      return fail(res, StatusCodes.FORBIDDEN, 'Tài khoản đã bị khóa. Vui lòng liên hệ Admin.')
    }

    return completeSignIn(req, res, account, { twoFactor: true })
  })

  const resendOtp = asyncHandler(async (req, res) => {
    const { challengeToken } = req.body || {}
    if (typeof challengeToken !== 'string' || !challengeToken) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Thiếu phiên xác thực. Vui lòng đăng nhập lại.')
    }

    const tokenHash = hashChallengeToken(challengeToken)
    const now = Date.now()
    const otp = generateOtp()

    // Giữ bản chụp OTP cũ trước khi cập nhật nguyên tử: nếu gửi mail lỗi sẽ khôi phục để mã cũ còn hiệu lực
    const previous = await OtpChallenge.findOneAndUpdate(
      {
        tokenHash,
        ...typeFilter,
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
      { returnDocument: 'before' }
    )

    if (!previous) {
      const existing = await OtpChallenge.findOne({ tokenHash, ...typeFilter })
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

    const account = await Model.findById(previous.userId).select(
      isCustomer ? 'email fullName portalEnabled' : 'email displayName isActive'
    )
    if (!account || !isAccountActive(account, principalType)) {
      await OtpChallenge.deleteOne({ _id: previous._id })
      return fail(res, StatusCodes.FORBIDDEN, 'Tài khoản đã bị khóa. Vui lòng liên hệ Admin.')
    }

    const issueLimit = consumeOtpIssueLimit({
      principalType,
      userId: account._id,
      ip: req.ip,
      cooldownMs: 0,
      now,
    })
    if (!issueLimit.ok) {
      await OtpChallenge.updateOne(
        { _id: previous._id, resendCount: previous.resendCount + 1 },
        {
          $set: {
            otpHash: previous.otpHash,
            expiresAt: previous.expiresAt,
            resendAvailableAt: previous.resendAvailableAt,
            resendCount: previous.resendCount,
          },
        }
      ).catch(() => {})
      return fail(
        res,
        StatusCodes.TOO_MANY_REQUESTS,
        'Yêu cầu gửi lại mã quá nhiều lần. Vui lòng thử lại sau 15 phút.'
      )
    }

    try {
      await sendLoginOtpEmail({
        to: account.email,
        displayName: getAccountDisplayName(account, principalType),
        otp,
        ttlSeconds: OTP_TTL_MS / 1000,
      })
    } catch (error) {
      issueLimit.refund()
      // Khôi phục OTP cũ nếu chưa có challenge mới ghi đè
      await OtpChallenge.updateOne(
        { _id: previous._id, resendCount: previous.resendCount + 1 },
        {
          $set: {
            otpHash: previous.otpHash,
            expiresAt: previous.expiresAt,
            resendAvailableAt: previous.resendAvailableAt,
            resendCount: previous.resendCount,
          },
        }
      ).catch(() => {})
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
    const token = req.cookies?.[cookieName]
    if (typeof token !== 'string' || !token) {
      return fail(res, StatusCodes.UNAUTHORIZED, 'Không tìm thấy refresh token')
    }

    const now = new Date()
    const tokenHash = hashRefreshToken(token)

    // Luôn lọc theo principalType để cookie của phía kia không tìm thấy và không xóa nhầm session của phía kia
    let session = await Session.findOne({ refreshToken: tokenHash, ...typeFilter })
    let alreadyRotated = false
    if (!session) {
      session = await Session.findOne({
        previousRefreshToken: tokenHash,
        rotatedAt: { $gt: new Date(now.getTime() - REFRESH_GRACE_MS) },
        ...typeFilter,
      })
      if (!session) {
        const reused = await Session.findOne({ previousRefreshToken: tokenHash, ...typeFilter })
          .select('_id')
          .lean()
        if (reused) {
          await revokeSessions({ _id: reused._id, ...typeFilter })
          res.clearCookie(cookieName, getRefreshCookieOptions())
          return fail(res, StatusCodes.FORBIDDEN, 'Phiên đăng nhập không còn an toàn, vui lòng đăng nhập lại')
        }
        return fail(res, StatusCodes.FORBIDDEN, 'Refresh token không hợp lệ')
      }
      alreadyRotated = true
    }

    if (session.expiresAt <= now) {
      await revokeSessions({ _id: session._id, ...typeFilter })
      res.clearCookie(cookieName, getRefreshCookieOptions())
      return fail(res, StatusCodes.FORBIDDEN, 'Refresh token đã hết hạn')
    }

    const account = await loadAccountById(Model, session.userId, principalType)
    if (!account || !isAccountActive(account, principalType)) {
      await revokeSessions({ _id: session._id, ...typeFilter })
      res.clearCookie(cookieName, getRefreshCookieOptions())
      return fail(res, StatusCodes.FORBIDDEN, 'Tài khoản không khả dụng')
    }

    if (!alreadyRotated) {
      const nextToken = generateRefreshToken()
      const rotated = await Session.findOneAndUpdate(
        { _id: session._id, refreshToken: tokenHash, ...typeFilter },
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
        res.cookie(cookieName, nextToken, getRefreshCookieOptions())
      } else if (
        !(await Session.exists({ _id: session._id, previousRefreshToken: tokenHash, ...typeFilter }))
      ) {
        return fail(res, StatusCodes.FORBIDDEN, 'Refresh token không hợp lệ')
      }
    }

    return send(res, {
      accessToken: signPrincipalAccessToken(account, session._id, principalType),
    })
  })

  const signOut = asyncHandler(async (req, res) => {
    const token = req.cookies?.[cookieName]
    let session = null
    if (typeof token === 'string' && token) {
      session = await Session.findOneAndDelete({ ...sessionTokenFilter(token), ...typeFilter })
    }
    res.clearCookie(cookieName, getRefreshCookieOptions())

    if (session?.userId) {
      if (!isCustomer) {
        await closeOpenPresence(session._id, new Date())
      }
      await disconnectSessions([session._id]).catch(() => {})
      const account = await Model.findById(session.userId).select(
        isCustomer ? 'fullName' : 'displayName'
      )
      const name = account ? getAccountDisplayName(account, principalType) : String(session.userId)
      await recordAuditLog({
        req,
        actorId: isCustomer ? null : session.userId,
        action: 'AUTH_LOGOUT',
        targetType,
        targetId: session.userId,
        targetName: name,
        summary: isCustomer ? 'Khách hàng đăng xuất' : 'Người dùng đăng xuất',
        details: { principalType },
      })
    }

    return noContent(res)
  })

  const changePassword = asyncHandler(async (req, res) => {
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

    const principalId = isCustomer ? req.customer?._id : req.user?._id
    const account = await loadAccountById(Model, principalId, principalType, { withPassword: true })
    if (!account || !account.hashedPassword) {
      return fail(res, StatusCodes.NOT_FOUND, 'Tài khoản không tồn tại.')
    }

    const passwordCorrect = await bcrypt.compare(currentPassword, account.hashedPassword)
    if (!passwordCorrect) {
      const displayName = getAccountDisplayName(account, principalType)
      await recordAuditLog({
        req,
        actorId: isCustomer ? null : account._id,
        action: isCustomer ? 'CUSTOMER_PORTAL_CHANGE_PASSWORD' : 'USER_CHANGE_PASSWORD',
        targetType,
        targetId: account._id,
        targetName: displayName,
        outcome: 'failure',
        summary: `Đổi mật khẩu thất bại cho "${account.username}": mật khẩu hiện tại không đúng`,
        details: { principalType, username: account.username },
      })
      return fail(res, StatusCodes.BAD_REQUEST, 'Mật khẩu hiện tại không đúng.')
    }

    account.hashedPassword = await bcrypt.hash(newPassword, BCRYPT_COST)
    if (isCustomer) {
      account.mustChangePassword = false
    }
    await account.save()

    const currentSid = req.auth?.sid || null
    const currentRefreshToken = req.cookies?.[cookieName]
    const currentTokenHash =
      typeof currentRefreshToken === 'string' && currentRefreshToken
        ? hashRefreshToken(currentRefreshToken)
        : null
    // Ưu tiên sid đã được xác thực trong access token thay vì cookie có thể cũ / khác phiên
    await revokeSessions({
      userId: account._id,
      ...typeFilter,
      ...(currentSid
        ? { _id: { $ne: currentSid } }
        : currentTokenHash
          ? { refreshToken: { $ne: currentTokenHash }, previousRefreshToken: { $ne: currentTokenHash } }
          : {}),
    })
    await OtpChallenge.deleteMany({ userId: account._id, ...typeFilter })

    const displayName = getAccountDisplayName(account, principalType)
    await recordAuditLog({
      req,
      actorId: isCustomer ? null : account._id,
      action: isCustomer ? 'CUSTOMER_PORTAL_CHANGE_PASSWORD' : 'USER_CHANGE_PASSWORD',
      targetType,
      targetId: account._id,
      targetName: displayName,
      summary: `Đổi mật khẩu tài khoản "${account.username}"`,
      details: { principalType, username: account.username },
    })

    return okMessage(res, 'Đổi mật khẩu thành công.')
  })

  const updateTwoFactor = asyncHandler(async (req, res) => {
    const { enabled, password } = req.body ?? {}
    if (typeof enabled !== 'boolean') {
      return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái bảo mật 2 lớp không hợp lệ.')
    }

    const principalId = isCustomer ? req.customer?._id : req.user?._id
    const account = await loadAccountById(Model, principalId, principalType, {
      withPassword: !enabled,
    })
    if (!account) {
      return fail(res, StatusCodes.NOT_FOUND, 'Tài khoản không tồn tại.')
    }

    const currentEnabled = account.twoFactorEnabled !== false
    const displayName = getAccountDisplayName(account, principalType)

    if (!enabled) {
      if (typeof password !== 'string' || !password) {
        return fail(
          res,
          StatusCodes.BAD_REQUEST,
          'Vui lòng nhập mật khẩu hiện tại để tắt bảo mật 2 lớp.'
        )
      }
      if (
        Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES ||
        !account.hashedPassword ||
        !(await bcrypt.compare(password, account.hashedPassword))
      ) {
        await recordAuditLog({
          req,
          actorId: isCustomer ? null : account._id,
          action: isCustomer ? 'CUSTOMER_PORTAL_TWO_FACTOR_UPDATE' : 'USER_TWO_FACTOR_UPDATE',
          targetType,
          targetId: account._id,
          targetName: displayName,
          outcome: 'failure',
          summary: `Tắt bảo mật 2 lớp thất bại cho "${account.username}": mật khẩu không đúng`,
          details: { principalType, username: account.username, requested: false },
        })
        return fail(res, StatusCodes.BAD_REQUEST, 'Mật khẩu hiện tại không đúng.')
      }
    } else if (!account.email) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        'Tài khoản chưa có email để nhận mã OTP bảo mật 2 lớp.'
      )
    }

    if (currentEnabled !== enabled) {
      account.twoFactorEnabled = enabled
      await account.save()
      if (!enabled) {
        await OtpChallenge.deleteMany({ userId: account._id, ...typeFilter })
      }
      await recordAuditLog({
        req,
        actorId: isCustomer ? null : account._id,
        action: isCustomer ? 'CUSTOMER_PORTAL_TWO_FACTOR_UPDATE' : 'USER_TWO_FACTOR_UPDATE',
        targetType,
        targetId: account._id,
        targetName: displayName,
        summary: `${enabled ? 'Bật' : 'Tắt'} bảo mật 2 lớp cho tài khoản "${account.username}"`,
        details: { principalType, username: account.username, before: currentEnabled, after: enabled },
      })
    }

    const message = enabled
      ? 'Đã bật bảo mật 2 lớp (OTP qua email).'
      : 'Đã tắt bảo mật 2 lớp.'
    if (isCustomer) {
      return send(res, {
        message,
        customer: toPortalCustomer(account),
        systemOtpEnabled: isOtpEnabled(),
      })
    }
    return send(res, {
      message,
      user: toPublicUser(account),
      systemOtpEnabled: isOtpEnabled(),
    })
  })

  return {
    signIn,
    verifyOtp,
    resendOtp,
    refreshToken,
    signOut,
    changePassword,
    updateTwoFactor,
  }
}
