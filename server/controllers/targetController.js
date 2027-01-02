import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import RecurringTarget from '#models/RecurringTarget.js'
import TargetLog from '#models/TargetLog.js'
import User from '#models/User.js'
import { fail, ok } from '#utils/response.js'
import { resolvePeriodKey } from '#utils/periodKey.js'
import { getAuditChanges, recordAuditLog } from '#utils/auditLogger.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { parseBulkIds, partitionObjectIds, respondBulkDelete } from '#utils/bulkDelete.js'
import { hasPermission } from '#domain/permissions.js'
import { STAFF_ROLES } from '#utils/constants.js'
import { normalizeHttpUrl } from '#utils/url.js'
import { isPeriodInTarget, previousPeriodKey, targetCountFor } from '#domain/targetPeriod.js'
import { emitTargetsEvent } from '#modules/realtime/socketHub.js'

const actorOf = (req) => ({
  actorId: req.user?._id ? String(req.user._id) : null,
  actorName: req.user?.displayName || req.user?.username || 'Thành viên',
})

const canManageTargets = (user) => hasPermission(user, 'target.manage')

const FREQUENCY_LABEL = { WEEKLY: 'tuần', MONTHLY: 'tháng' }
const TARGET_CATEGORIES = ['CONTENT', 'VIDEO', 'SOCIAL', 'SEO', 'OTHER']

// Rỗng / null -> { value: null }; sai định dạng (hoặc boolean/number) -> { error: true }
const parseOptionalDate = (value) => {
  if (value == null || value === '') return { value: null }
  if (typeof value !== 'string' && !(value instanceof Date)) return { error: true }
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? { error: true } : { value: date }
}

const loadActiveAssigneeIds = async (rawAssignees) => {
  const validIds = [
    ...new Set(
      (Array.isArray(rawAssignees) ? rawAssignees : [])
        .filter((id) => mongoose.isValidObjectId(id))
        .map(String)
    ),
  ]
  if (validIds.length === 0) return []
  const users = await User.find({ _id: { $in: validIds }, isActive: true }).select('_id').lean()
  return users.map((u) => u._id)
}

const logTargetAction = (req, action, target, summary, details) =>
  recordAuditLog({
    req,
    action,
    targetType: 'RecurringTarget',
    targetId: target._id,
    targetName: target.title,
    summary,
    details,
  })

// GET /api/v1/workspace/targets?frequency=WEEKLY&period=2026-W50
const listTargetsWithProgress = asyncHandler(async (req, res) => {
  const frequency = req.query.frequency === 'MONTHLY' ? 'MONTHLY' : 'WEEKLY'
  const periodKey = resolvePeriodKey(frequency, req.query.period)

  const filter = { isActive: true, frequency }
  if (!canManageTargets(req.user)) {
    filter.assignees = req.user._id
  }

  const targets = await RecurringTarget.find(filter)
    .populate('assignees', 'displayName username role')
    .populate('createdBy', 'displayName username')
    .sort({ createdAt: -1 })
    .lean()

  const inPeriod = targets.filter((t) => isPeriodInTarget(t, periodKey))
  const targetIds = inPeriod.map((t) => t._id)
  const logs = await TargetLog.find({
    targetId: { $in: targetIds },
    periodKey,
  })
    .populate('submittedBy', 'displayName username')
    .sort({ createdAt: -1 })
    .lean()

  const completedMap = new Map()
  const logsByTarget = new Map()

  for (const log of logs) {
    const key = String(log.targetId)
    completedMap.set(key, (completedMap.get(key) || 0) + Number(log.quantity || 0))
    const arr = logsByTarget.get(key) || []
    arr.push(log)
    logsByTarget.set(key, arr)
  }

  const data = inPeriod.map((t) => {
    const completed = completedMap.get(String(t._id)) || 0
    const targetCount = targetCountFor(t, periodKey, logsByTarget.get(String(t._id)) || [])
    const percentage = Math.min(100, Math.round((completed / targetCount) * 100))
    return {
      ...t,
      targetCount,
      periodKey,
      completedCount: completed,
      percentage,
      isCompleted: completed >= targetCount,
      logs: logsByTarget.get(String(t._id)) || [],
    }
  })

  return ok(res, { frequency, periodKey, items: data })
})

// POST /api/v1/workspace/targets
const createTarget = asyncHandler(async (req, res) => {
  if (!canManageTargets(req.user)) {
    return fail(res, StatusCodes.FORBIDDEN, 'Chỉ quản trị viên hoặc PM mới được tạo chỉ tiêu')
  }

  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : ''
  const targetCount = Number(req.body?.targetCount)
  const frequency = req.body?.frequency === 'MONTHLY' ? 'MONTHLY' : 'WEEKLY'
  const category = TARGET_CATEGORIES.includes(req.body?.category)
    ? req.body.category
    : 'CONTENT'
  const unitLabel =
    typeof req.body?.unitLabel === 'string' && req.body.unitLabel.trim()
      ? req.body.unitLabel.trim()
      : 'bài'

  const assigneeIds = await loadActiveAssigneeIds(req.body?.assignees)

  if (!title || title.length > 150) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Tên đầu việc chỉ tiêu phải từ 1 đến 150 ký tự')
  }
  if (unitLabel.length > 30) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Đơn vị tính tối đa 30 ký tự')
  }
  if (!Number.isInteger(targetCount) || targetCount < 1 || targetCount > 10000) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Số lượng yêu cầu phải là số nguyên từ 1 đến 10000')
  }
  if (assigneeIds.length === 0) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Cần chọn ít nhất một nhân sự phụ trách')
  }

  const startParsed = parseOptionalDate(req.body?.startDate)
  const endParsed = parseOptionalDate(req.body?.endDate)
  if (startParsed.error || endParsed.error) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Ngày bắt đầu hoặc ngày kết thúc không hợp lệ')
  }
  const startDate = startParsed.value ?? new Date()
  const endDate = endParsed.value
  if (endDate && endDate < startDate) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Ngày kết thúc phải sau ngày bắt đầu')
  }

  const created = await RecurringTarget.create({
    title,
    category,
    frequency,
    targetCount,
    unitLabel,
    assignees: assigneeIds,
    startDate,
    endDate,
    createdBy: req.user._id,
  })

  await logTargetAction(
    req,
    'TARGET_CREATE',
    created,
    `Tạo chỉ tiêu "${created.title}": ${created.targetCount} ${created.unitLabel}/${FREQUENCY_LABEL[created.frequency]}`,
    {
      frequency: created.frequency,
      category: created.category,
      targetCount: created.targetCount,
      unitLabel: created.unitLabel,
      assignees: created.assignees,
    }
  )

  const populated = await RecurringTarget.findById(created._id)
    .populate('assignees', 'displayName username role')
    .lean()

  emitTargetsEvent(
    'targets:changed',
    {
      ...actorOf(req),
      action: 'created',
      targetId: String(created._id),
      frequency: created.frequency,
      summary: `đã tạo chỉ tiêu "${created.title}"`,
    },
    created.assignees
  )

  return ok(res, populated, StatusCodes.CREATED)
})

// POST /api/v1/workspace/targets/:id/logs
const addTargetLog = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy chỉ tiêu')
  }

  const target = await RecurringTarget.findOne({ _id: req.params.id, isActive: true })
  if (!target) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy chỉ tiêu')
  }

  const isAssigned = target.assignees.some((id) => String(id) === String(req.user._id))
  if (!canManageTargets(req.user) && !isAssigned) {
    return fail(res, StatusCodes.FORBIDDEN, 'Bạn không thuộc nhóm phụ trách chỉ tiêu này')
  }

  const quantity = Number(req.body?.quantity ?? 1)
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 500) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Số lượng nộp phải từ 1 đến 500')
  }

  const currentKey = resolvePeriodKey(target.frequency)
  const periodKey = resolvePeriodKey(target.frequency, req.body?.periodKey)
  // Key có dạng YYYY-Www / YYYY-MM đã đệm số 0 nên so sánh chuỗi đúng thứ tự thời gian
  if (periodKey > currentKey) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Không thể nộp cho kỳ chưa tới')
  }

  if (!isPeriodInTarget(target, periodKey)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Kỳ này nằm ngoài thời gian áp dụng của chỉ tiêu')
  }
  if (!canManageTargets(req.user) && periodKey < previousPeriodKey(target.frequency)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Chỉ được nộp cho kỳ này hoặc kỳ liền trước')
  }

  // Chỉ nhận liên kết http(s): client render proofUrl thành thẻ <a>, javascript: sẽ chạy mã khi bấm
  const proof = normalizeHttpUrl(req.body?.proofUrl)
  if (proof.error) return fail(res, StatusCodes.BAD_REQUEST, proof.error)

  // Nộp bù cho kỳ cũ: giữ nguyên chỉ tiêu đã ghi nhận của kỳ đó (log cũ hoặc mốc đã khóa) thay vì ghi đè bằng targetCount hiện tại
  let logTargetCount = target.targetCount
  if (periodKey < currentKey) {
    const prior = await TargetLog.findOne({
      targetId: target._id,
      periodKey,
      targetCount: { $ne: null },
    })
      .sort({ createdAt: -1 })
      .select('targetCount')
      .lean()
    const locked = (target.lockedPeriodTargets || []).find((entry) => entry.periodKey === periodKey)
    if (prior?.targetCount) logTargetCount = prior.targetCount
    else if (locked?.targetCount) logTargetCount = locked.targetCount
  }

  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : ''
  if (note.length > 1000) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Ghi chú tối đa 1000 ký tự')
  }

  const log = await TargetLog.create({
    targetId: target._id,
    periodKey,
    quantity,
    targetCount: logTargetCount,
    proofUrl: proof.value,
    note,
    submittedBy: req.user._id,
  })

  await logTargetAction(
    req,
    'TARGET_LOG_ADD',
    target,
    `Nộp ${quantity} ${target.unitLabel} cho chỉ tiêu "${target.title}" (${periodKey})`,
    { logId: log._id, periodKey, quantity, proofUrl: log.proofUrl }
  )

  const populatedLog = await TargetLog.findById(log._id)
    .populate('submittedBy', 'displayName username')
    .lean()

  emitTargetsEvent(
    'targets:changed',
    {
      ...actorOf(req),
      action: 'log_added',
      targetId: String(target._id),
      frequency: target.frequency,
      periodKey,
      summary: `đã nộp kết quả cho chỉ tiêu "${target.title}"`,
    },
    target.assignees
  )

  return ok(res, populatedLog, StatusCodes.CREATED)
})

// DELETE /api/v1/workspace/targets/:id
const deleteTarget = asyncHandler(async (req, res) => {
  if (!canManageTargets(req.user)) {
    return fail(res, StatusCodes.FORBIDDEN, 'Bạn không có quyền xóa chỉ tiêu')
  }
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy chỉ tiêu')
  }

  const target = await RecurringTarget.findOne({ _id: req.params.id, isActive: true })
  if (!target) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy chỉ tiêu')
  }

  // Ngừng áp dụng, giữ lịch sử nộp
  await RecurringTarget.updateOne({ _id: target._id }, { $set: { isActive: false } })

  await logTargetAction(req, 'TARGET_DELETE', target, `Xóa chỉ tiêu "${target.title}"`, {
    frequency: target.frequency,
    targetCount: target.targetCount,
  })

  emitTargetsEvent(
    'targets:changed',
    {
      ...actorOf(req),
      action: 'deleted',
      targetId: String(target._id),
      frequency: target.frequency,
      summary: `đã lưu trữ chỉ tiêu "${target.title}"`,
    },
    target.assignees
  )

  return ok(res, { _id: target._id })
})

// POST /api/v1/workspace/targets/bulk-delete
const bulkDeleteTargets = asyncHandler(async (req, res) => {
  if (!canManageTargets(req.user)) {
    return fail(res, StatusCodes.FORBIDDEN, 'Bạn không có quyền xóa chỉ tiêu')
  }
  const parsed = parseBulkIds(req.body?.ids)
  if (parsed.error) return fail(res, StatusCodes.BAD_REQUEST, parsed.error)

  const { validIds, invalidFailures } = partitionObjectIds(
    parsed.ids,
    'Không tìm thấy chỉ tiêu'
  )
  const objectIds = validIds.map((id) => new mongoose.Types.ObjectId(id))

  const targets =
    objectIds.length > 0 ? await RecurringTarget.find({ _id: { $in: objectIds }, isActive: true }) : []
  const targetMap = new Map(targets.map((t) => [String(t._id), t]))

  const deletable = []
  const failed = [...invalidFailures]

  for (const id of validIds) {
    const target = targetMap.get(id)
    if (!target) {
      failed.push({ id, name: id, reason: 'Không tìm thấy chỉ tiêu' })
      continue
    }
    deletable.push(target)
  }

  const deletedIds = deletable.map((t) => String(t._id))
  if (deletable.length > 0) {
    const deletableIds = deletable.map((t) => t._id)
    await RecurringTarget.updateMany({ _id: { $in: deletableIds } }, { $set: { isActive: false } })

    for (const target of deletable) {
      await logTargetAction(req, 'TARGET_DELETE', target, `Xóa chỉ tiêu "${target.title}"`, {
        frequency: target.frequency,
        targetCount: target.targetCount,
      })
    }
    emitTargetsEvent(
      'targets:changed',
      {
        ...actorOf(req),
        action: 'bulk_deleted',
        summary: `đã lưu trữ ${deletable.length} chỉ tiêu`,
      },
      deletable.flatMap((t) => t.assignees || [])
    )
  }

  return respondBulkDelete(res, {
    deletedIds,
    failed,
    entityLabel: 'chỉ tiêu',
  })
})

// GET /api/v1/workspace/targets/staff
const listTargetStaff = asyncHandler(async (req, res) => {
  if (!canManageTargets(req.user)) {
    return ok(res, [])
  }
  const users = await User.find({ isActive: true, role: { $in: STAFF_ROLES } })
    .select('_id displayName role')
    .sort({ displayName: 1 })
    .lean()

  return ok(res, users)
})

// PATCH /api/v1/workspace/targets/:id   (admin / PM) - không cho đổi tần suất vì sẽ lệch các kỳ đã nộp
const updateTarget = asyncHandler(async (req, res) => {
  if (!canManageTargets(req.user)) {
    return fail(res, StatusCodes.FORBIDDEN, 'Bạn không có quyền sửa chỉ tiêu')
  }
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy chỉ tiêu')
  }
  const target = await RecurringTarget.findOne({ _id: req.params.id, isActive: true })
  if (!target) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy chỉ tiêu')

  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
  const before = target.toObject()
  const changedFields = []

  if (Object.hasOwn(body, 'title')) {
    const title = typeof body.title === 'string' ? body.title.trim() : ''
    if (!title || title.length > 150) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Tên đầu việc chỉ tiêu phải từ 1 đến 150 ký tự')
    }
    target.title = title
    changedFields.push('title')
  }
  if (Object.hasOwn(body, 'category')) {
    if (!TARGET_CATEGORIES.includes(body.category)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Nhóm chỉ tiêu không hợp lệ')
    }
    target.category = body.category
    changedFields.push('category')
  }
  if (Object.hasOwn(body, 'targetCount')) {
    const targetCount = Number(body.targetCount)
    if (!Number.isInteger(targetCount) || targetCount < 1 || targetCount > 10000) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Số lượng yêu cầu phải là số nguyên từ 1 đến 10000')
    }
    if (targetCount !== before.targetCount) {
      // Khóa chỉ tiêu kỳ liền trước (nếu nằm trong hiệu lực và chưa khóa) để sửa targetCount không làm lệch % kỳ cũ
      const prevKey = previousPeriodKey(target.frequency)
      if (
        isPeriodInTarget(target, prevKey) &&
        !(target.lockedPeriodTargets || []).some((entry) => entry.periodKey === prevKey)
      ) {
        if (!Array.isArray(target.lockedPeriodTargets)) target.lockedPeriodTargets = []
        target.lockedPeriodTargets.push({ periodKey: prevKey, targetCount: before.targetCount })
      }
    }
    target.targetCount = targetCount
    changedFields.push('targetCount')
  }
  if (Object.hasOwn(body, 'unitLabel')) {
    const unitLabel = typeof body.unitLabel === 'string' ? body.unitLabel.trim() : ''
    if (!unitLabel || unitLabel.length > 30) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Đơn vị tính phải từ 1 đến 30 ký tự')
    }
    target.unitLabel = unitLabel
    changedFields.push('unitLabel')
  }
  if (Object.hasOwn(body, 'assignees')) {
    const assigneeIds = await loadActiveAssigneeIds(body.assignees)
    if (assigneeIds.length === 0) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Cần chọn ít nhất một nhân sự phụ trách')
    }
    target.assignees = assigneeIds
    changedFields.push('assignees')
  }
  if (Object.hasOwn(body, 'endDate')) {
    const parsed = parseOptionalDate(body.endDate)
    if (parsed.error) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Ngày kết thúc không hợp lệ')
    }
    if (parsed.value && parsed.value < target.startDate) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Ngày kết thúc phải sau ngày bắt đầu')
    }
    target.endDate = parsed.value
    changedFields.push('endDate')
  }
  if (changedFields.length === 0) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng cung cấp thông tin cần cập nhật')
  }

  await target.save()
  await logTargetAction(req, 'TARGET_UPDATE', target, `Cập nhật chỉ tiêu "${target.title}"`, {
    changes: getAuditChanges(before, target, changedFields),
  })

  const populated = await RecurringTarget.findById(target._id)
    .populate('assignees', 'displayName username role')
    .lean()
  emitTargetsEvent(
    'targets:changed',
    {
      ...actorOf(req),
      action: 'updated',
      targetId: String(target._id),
      frequency: target.frequency,
      summary: `đã cập nhật chỉ tiêu "${target.title}"`,
    },
    [...(before.assignees || []), ...(target.assignees || [])]
  )
  return ok(res, populated)
})

// DELETE /api/v1/workspace/targets/:id/logs/:logId   (admin / PM, hoặc chính người đã nộp)
const deleteTargetLog = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id) || !mongoose.isValidObjectId(req.params.logId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy lượt nộp')
  }
  const target = await RecurringTarget.findOne({ _id: req.params.id, isActive: true })
  if (!target) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy chỉ tiêu')

  const log = await TargetLog.findOne({ _id: req.params.logId, targetId: target._id })
  if (!log) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy lượt nộp')

  const isOwner = String(log.submittedBy) === String(req.user._id)
  if (!canManageTargets(req.user) && !isOwner) {
    return fail(res, StatusCodes.FORBIDDEN, 'Bạn chỉ được xóa lượt nộp của chính mình')
  }

  if (!canManageTargets(req.user) && log.periodKey < previousPeriodKey(target.frequency)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Chỉ được xóa lượt nộp của kỳ này hoặc kỳ liền trước')
  }

  const currentKey = resolvePeriodKey(target.frequency)
  if (log.periodKey < currentKey && log.targetCount) {
    const alreadyLocked = (target.lockedPeriodTargets || []).some(
      (entry) => entry.periodKey === log.periodKey
    )
    if (!alreadyLocked) {
      await RecurringTarget.updateOne(
        { _id: target._id, 'lockedPeriodTargets.periodKey': { $ne: log.periodKey } },
        {
          $push: {
            lockedPeriodTargets: { periodKey: log.periodKey, targetCount: log.targetCount },
          },
        }
      )
    }
  }

  await log.deleteOne()
  await logTargetAction(
    req,
    'TARGET_LOG_DELETE',
    target,
    `Xóa lượt nộp ${log.quantity} ${target.unitLabel} của chỉ tiêu "${target.title}" (${log.periodKey})`,
    {
      logId: log._id,
      periodKey: log.periodKey,
      quantity: log.quantity,
      submittedBy: log.submittedBy,
    }
  )
  emitTargetsEvent(
    'targets:changed',
    {
      ...actorOf(req),
      action: 'log_deleted',
      targetId: String(target._id),
      frequency: target.frequency,
      periodKey: log.periodKey,
      summary: `đã xóa lượt nộp của chỉ tiêu "${target.title}"`,
    },
    target.assignees
  )
  return ok(res, { _id: log._id })
})

export {
  listTargetsWithProgress,
  createTarget,
  updateTarget,
  addTargetLog,
  deleteTargetLog,
  deleteTarget,
  bulkDeleteTargets,
  listTargetStaff,
}