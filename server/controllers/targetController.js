import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import RecurringTarget from '#models/RecurringTarget.js'
import TargetLog from '#models/TargetLog.js'
import User from '#models/User.js'
import { fail } from '#utils/response.js'
import { resolvePeriodKey } from '#utils/periodKey.js'
import { getAuditChanges, recordAuditLog } from '#utils/auditLogger.js'

const canManageTargets = (user) => ['admin', 'pm'].includes(user?.role)

const FREQUENCY_LABEL = { WEEKLY: 'tuần', MONTHLY: 'tháng' }
const TARGET_CATEGORIES = ['CONTENT', 'VIDEO', 'SOCIAL', 'SEO', 'OTHER']

// Rỗng / null -> { value: null }; sai định dạng -> { error: true }
const parseOptionalDate = (value) => {
  if (value == null || value === '') return { value: null }
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? { error: true } : { value: date }
}

const loadActiveAssigneeIds = async (rawAssignees) => {
  const validIds = [
    ...new Set((Array.isArray(rawAssignees) ? rawAssignees : []).filter((id) => mongoose.isValidObjectId(id)).map(String)),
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
const listTargetsWithProgress = async (req, res, next) => {
  try {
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

    const targetIds = targets.map((t) => t._id)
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

    const data = targets.map((t) => {
      const completed = completedMap.get(String(t._id)) || 0
      const percentage = Math.min(100, Math.round((completed / t.targetCount) * 100))
      return {
        ...t,
        periodKey,
        completedCount: completed,
        percentage,
        isCompleted: completed >= t.targetCount,
        logs: logsByTarget.get(String(t._id)) || [],
      }
    })

    return res.status(StatusCodes.OK).json({
      success: true,
      data: { frequency, periodKey, items: data },
    })
  } catch (error) {
    next(error)
  }
}

// POST /api/v1/workspace/targets
const createTarget = async (req, res, next) => {
  try {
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

    const rawAssignees = Array.isArray(req.body?.assignees) ? req.body.assignees : []
    const validIds = [...new Set(rawAssignees.filter((id) => mongoose.isValidObjectId(id)).map(String))]

    if (!title) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Tên đầu việc chỉ tiêu là bắt buộc')
    }
    if (!Number.isInteger(targetCount) || targetCount < 1) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Số lượng yêu cầu phải là số nguyên lớn hơn 0')
    }
    if (validIds.length === 0) {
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

    const activeUsers = await User.find({ _id: { $in: validIds }, isActive: true })
      .select('_id')
      .lean()
    if (activeUsers.length === 0) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Danh sách nhân sự phụ trách không hợp lệ')
    }

    const created = await RecurringTarget.create({
      title,
      category,
      frequency,
      targetCount,
      unitLabel,
      assignees: activeUsers.map((u) => u._id),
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

    return res.status(StatusCodes.CREATED).json({ success: true, data: populated })
  } catch (error) {
    next(error)
  }
}

// POST /api/v1/workspace/targets/:id/logs
const addTargetLog = async (req, res, next) => {
  try {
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

    const periodKey = resolvePeriodKey(target.frequency, req.body?.periodKey)
    // Key có dạng YYYY-Www / YYYY-MM đã đệm số 0 nên so sánh chuỗi đúng thứ tự thời gian
    if (periodKey > resolvePeriodKey(target.frequency)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Không thể nộp cho kỳ chưa tới')
    }
    const log = await TargetLog.create({
      targetId: target._id,
      periodKey,
      quantity,
      proofUrl: typeof req.body?.proofUrl === 'string' ? req.body.proofUrl.trim() : '',
      note: typeof req.body?.note === 'string' ? req.body.note.trim() : '',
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

    return res.status(StatusCodes.CREATED).json({ success: true, data: populatedLog })
  } catch (error) {
    next(error)
  }
}

// DELETE /api/v1/workspace/targets/:id
const archiveTarget = async (req, res, next) => {
  try {
    if (!canManageTargets(req.user)) {
      return fail(res, StatusCodes.FORBIDDEN, 'Bạn không có quyền lưu trữ chỉ tiêu')
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy chỉ tiêu')
    }

    // Điều kiện isActive: chỉ lưu trữ chỉ tiêu đang hoạt động (không ghi log lặp khi bấm lại)
    const target = await RecurringTarget.findOneAndUpdate(
      { _id: req.params.id, isActive: true },
      { isActive: false },
      { new: true }
    )
    if (!target) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy chỉ tiêu')
    }

    await logTargetAction(req, 'TARGET_ARCHIVE', target, `Lưu trữ chỉ tiêu "${target.title}"`, {
      frequency: target.frequency,
      targetCount: target.targetCount,
    })

    return res.status(StatusCodes.OK).json({ success: true, data: { _id: target._id } })
  } catch (error) {
    next(error)
  }
}

// GET /api/v1/workspace/targets/staff
const listTargetStaff = async (req, res, next) => {
  try {
    if (!canManageTargets(req.user)) {
      return res.status(StatusCodes.OK).json({ success: true, data: [] })
    }
    const users = await User.find({ isActive: true })
      .select('_id displayName username role')
      .sort({ displayName: 1, username: 1 })
      .lean()

    return res.status(StatusCodes.OK).json({ success: true, data: users })
  } catch (error) {
    next(error)
  }
}

// PATCH /api/v1/workspace/targets/:id   (admin / PM) - không cho đổi tần suất vì sẽ lệch các kỳ đã nộp
const updateTarget = async (req, res, next) => {
  try {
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
    return res.status(StatusCodes.OK).json({ success: true, data: populated })
  } catch (error) {
    next(error)
  }
}

// DELETE /api/v1/workspace/targets/:id/logs/:logId   (admin / PM, hoặc chính người đã nộp)
const deleteTargetLog = async (req, res, next) => {
  try {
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

    await log.deleteOne()
    await logTargetAction(
      req,
      'TARGET_LOG_DELETE',
      target,
      `Xóa lượt nộp ${log.quantity} ${target.unitLabel} của chỉ tiêu "${target.title}" (${log.periodKey})`,
      { logId: log._id, periodKey: log.periodKey, quantity: log.quantity, submittedBy: log.submittedBy }
    )
    return res.status(StatusCodes.OK).json({ success: true, data: { _id: log._id } })
  } catch (error) {
    next(error)
  }
}

export {
  listTargetsWithProgress,
  createTarget,
  updateTarget,
  addTargetLog,
  deleteTargetLog,
  archiveTarget,
  listTargetStaff,
}