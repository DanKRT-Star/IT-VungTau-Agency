import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Session from '#models/Session.js'
import StaffPresence from '#models/StaffPresence.js'
import User from '#models/User.js'
import { fail } from '#utils/response.js'
import { sessionTokenFilter } from '#utils/refreshToken.js'
import {
  closeOpenPresence,
  resolvePresencePeriod,
  STAFF_INACTIVITY_TIMEOUT_MS,
} from '#utils/staffPresence.js'

const STAFF_ROLES = ['pm', 'dev']

const createPresencePeriod = async (data) => {
  try {
    await StaffPresence.create(data)
  } catch (error) {
    if (error.code === 11000) return
    throw error
  }
}

// Ưu tiên sid trong access token (không phụ thuộc cookie, nên không bị lỗi khi cookie cross-site bị chặn).
// Token cũ chưa có sid thì quay lại cách cũ: dựa vào cookie refresh token.
const findCurrentAuthSession = async (req) => {
  const base = { userId: req.user._id, expiresAt: { $gt: new Date() } }
  if (req.auth?.sid && mongoose.isValidObjectId(req.auth.sid)) {
    return Session.findOne({ ...base, _id: req.auth.sid })
  }
  const token = req.cookies?.refreshToken
  if (typeof token !== 'string' || !token) return null
  return Session.findOne({ ...base, ...sessionTokenFilter(token) })
}

const recordPresenceHeartbeat = async (req, res, next) => {
  try {
    const authSession = await findCurrentAuthSession(req)
    if (!authSession) {
      return fail(res, StatusCodes.UNAUTHORIZED, 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.')
    }

    const now = new Date()
    const currentPresence = await StaffPresence.findOne({
      authSessionId: authSession._id,
      endedAt: null,
    }).sort({ startedAt: -1 })

    if (!currentPresence) {
      await createPresencePeriod({
        userId: req.user._id,
        authSessionId: authSession._id,
        startedAt: now,
        lastActivityAt: now,
      })
    } else if (
      now.getTime() - currentPresence.lastActivityAt.getTime() >= STAFF_INACTIVITY_TIMEOUT_MS
    ) {
      await closeOpenPresence(authSession._id, now, 'timeout')
      await createPresencePeriod({
        userId: req.user._id,
        authSessionId: authSession._id,
        startedAt: now,
        lastActivityAt: now,
      })
    } else {
      currentPresence.lastActivityAt = now
      await currentPresence.save()
    }

    return res.sendStatus(StatusCodes.NO_CONTENT)
  } catch (error) {
    next(error)
  }
}

const getStaffPresence = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Mã nhân sự không hợp lệ.')
    }

    const user = await User.findOne({
      _id: req.params.id,
      role: { $in: STAFF_ROLES },
    }).select('_id username email displayName phone role isActive createdAt')
    if (!user) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy tài khoản nhân sự.')

    const from = new Date(String(req.query.from ?? ''))
    const to = new Date(String(req.query.to ?? ''))
    if (
      Number.isNaN(from.getTime()) ||
      Number.isNaN(to.getTime()) ||
      from >= to ||
      to.getTime() - from.getTime() > 2 * 24 * 60 * 60 * 1000
    ) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Khoảng ngày xem thời gian online không hợp lệ.')
    }

    const overlapThreshold = new Date(from.getTime() - STAFF_INACTIVITY_TIMEOUT_MS)
    const presencePeriods = await StaffPresence.find({
      userId: user._id,
      startedAt: { $lt: to },
      $or: [
        { endedAt: { $gte: from } },
        { endedAt: null, lastActivityAt: { $gte: overlapThreshold } },
      ],
    })
      .sort({ startedAt: 1 })
      .limit(500)
      .lean()

    const now = new Date()
    const periods = presencePeriods
      .map((period) => ({
        _id: String(period._id),
        startedAt: period.startedAt,
        lastActivityAt: period.lastActivityAt,
        ...resolvePresencePeriod(period, now),
      }))
      .filter((period) => period.endedAt == null || period.endedAt >= from)

    return res.status(StatusCodes.OK).json({
      success: true,
      user: {
        _id: user._id,
        username: user.username,
        email: user.email,
        displayName: user.displayName,
        phone: user.phone || '',
        role: user.role,
        isActive: user.isActive,
        createdAt: user.createdAt,
      },
      periods,
    })
  } catch (error) {
    next(error)
  }
}

export { getStaffPresence, recordPresenceHeartbeat }
