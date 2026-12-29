import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import AuditLog from '#models/AuditLog.js'
import User from '#models/User.js'
import { fail, okPaged } from '#utils/response.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import {
  buildPaginationMeta,
  buildSearchRegex,
  getAsString,
  parsePagination,
  readSearchQuery,
} from '#utils/pagination.js'

const getAuditLogs = asyncHandler(async (req, res) => {
  // Không cho `all=true`: nhật ký tăng không giới hạn, tải hết một lần sẽ ngốn RAM. Luôn phân trang (tối đa 100 / trang).
  const paging = parsePagination({ ...req.query, all: undefined }, { defaultPageSize: 25 })
  if (paging.error) return fail(res, StatusCodes.BAD_REQUEST, paging.error)
  const { page, pageSize, skip } = paging

  const search = readSearchQuery(req.query.q)
  if (search.error) return fail(res, StatusCodes.BAD_REQUEST, search.error)

  const filter = {}
  const regex = buildSearchRegex(search.value)
  if (regex) {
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

  const listQuery = AuditLog.find(filter)
    .populate('actorId', 'displayName username role')
    .sort({ occurredAt: -1, _id: -1 })
  if (!paging.all) listQuery.skip(skip).limit(pageSize)

  const [logs, total] = await Promise.all([
    listQuery.lean(),
    AuditLog.countDocuments(filter),
  ])

  const targetIds = logs.map((log) => log.targetId)
  if (logs.length > 0) {
    const registeredModels = new Set(mongoose.modelNames())
    const populatableLogs = logs.filter((log) => registeredModels.has(log.targetType))
    if (populatableLogs.length > 0) {
      await AuditLog.populate(populatableLogs, {
        path: 'targetId',
        select: 'displayName fullName name projectName',
      })
    }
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

  return okPaged(res, data, buildPaginationMeta(paging, total))
})

export { getAuditLogs }