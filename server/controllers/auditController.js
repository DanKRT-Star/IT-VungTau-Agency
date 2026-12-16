import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import AuditLog from '#models/AuditLog.js'
import User from '#models/User.js'
import { fail } from '#utils/response.js'
import { asyncHandler } from '#utils/asyncHandler.js'

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const getAsString = (val) => (typeof val === 'string' ? val.trim() : '')

const getAuditLogs = asyncHandler(async (req, res) => {
  const page = Number(req.query.page ?? 1)
  const pageSize = Number(req.query.pageSize ?? 25)
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > 100000 ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 100
  ) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Thông tin phân trang không hợp lệ')
  }

  const filter = {}
  const query = getAsString(req.query.q)
  if (query.length > 100) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Từ khóa tìm kiếm không được vượt quá 100 ký tự')
  }
  if (query) {
    const regex = new RegExp(escapeRegex(query), 'i')
    const matchingActors = await User.find({
      $or: [{ displayName: regex }, { username: regex }],
    })
      .select('_id')
      .lean()

    const orConditions = [
      { action: regex },
      { targetType: regex },
      { targetName: regex },
      { summary: regex },
      { reason: regex },
      { 'request.ip': regex },
    ]
    if (matchingActors.length > 0) {
      orConditions.push({ actorId: { $in: matchingActors.map((actor) => actor._id) } })
    }
    filter.$or = orConditions
  }

  const action = getAsString(req.query.action)
  if (action) filter.action = action

  const targetType = getAsString(req.query.targetType)
  if (targetType) filter.targetType = targetType

  if (req.query.outcome !== undefined) {
    const outcome = getAsString(req.query.outcome)
    if (!['success', 'failure'].includes(outcome)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Kết quả audit không hợp lệ')
    }
    filter.outcome = outcome
  }

  if (req.query.actorId !== undefined) {
    const actorId = getAsString(req.query.actorId)
    if (!mongoose.isValidObjectId(actorId)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Mã người thực hiện không hợp lệ')
    }
    filter.actorId = actorId
  }

  const occurredAt = {}
  if (req.query.from !== undefined) {
    const from = new Date(getAsString(req.query.from))
    if (Number.isNaN(from.getTime())) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Ngày bắt đầu không hợp lệ')
    }
    occurredAt.$gte = from
  }
  if (req.query.to !== undefined) {
    const to = new Date(getAsString(req.query.to))
    if (Number.isNaN(to.getTime())) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Ngày kết thúc không hợp lệ')
    }
    occurredAt.$lte = to
  }
  if (occurredAt.$gte && occurredAt.$lte && occurredAt.$gte > occurredAt.$lte) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Khoảng thời gian không hợp lệ')
  }
  if (Object.keys(occurredAt).length > 0) filter.occurredAt = occurredAt

  const [logs, total] = await Promise.all([
    AuditLog.find(filter)
      .populate('actorId', 'displayName username role')
      .sort({ occurredAt: -1, _id: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    AuditLog.countDocuments(filter),
  ])

  const targetIds = logs.map((log) => log.targetId)
  if (logs.length > 0) {
    await AuditLog.populate(logs, {
      path: 'targetId',
      select: 'displayName fullName name projectName',
    })
  }

  const data = logs.map((log, index) => {
    const target = log.targetId
    if (target && typeof target === 'object') {
      log.targetName =
        log.targetName || target.displayName || target.fullName || target.name || target.projectName
    }
    log.targetId = targetIds[index]
    return log
  })

  return res.status(StatusCodes.OK).json({
    success: true,
    data,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  })
})

export { getAuditLogs }