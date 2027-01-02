import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Board from '#models/Board.js'
import Card from '#models/Card.js'
import Customer from '#models/Customer.js'
import Project from '#models/Project.js'
import User from '#models/User.js'
import Workspace from '#models/Workspace.js'
import Ticket from '#modules/ticket/Ticket.js'
import { notifyCustomer, notifyUsers } from '#modules/notification/notificationService.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { hasPermission } from '#domain/permissions.js'
import { getSupportStaffSlot } from '#domain/supportStaff.js'
import CustomerReview from './CustomerReview.js'
import { REVIEW_TAGS, REVIEW_TARGET_TYPES, normalizeReviewTags } from './reviewConstants.js'

const httpError = (statusCode, message) => {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
}

const parseRating = (value, { required = false, label = 'Điểm đánh giá' } = {}) => {
  if (value === undefined || value === null || value === '') {
    if (required) return { error: `Vui lòng chọn ${label.toLowerCase()} (1–5 sao).` }
    return { value: null }
  }
  const num = Number(value)
  if (!Number.isInteger(num) || num < 1 || num > 5) {
    return { error: `${label} phải là số nguyên từ 1 đến 5 sao.` }
  }
  return { value: num }
}

export const toPortalReviewDto = (review) => {
  if (!review) return null
  return {
    _id: review._id,
    targetType: review.targetType,
    targetId: review.targetId,
    targetName: review.targetName || '',
    resultRating: review.resultRating,
    staffRating: review.staffRating ?? null,
    primaryStaffName: review.primaryStaffName || '',
    supportStaffName: review.supportStaffName || '',
    supportStaffRating: review.supportStaffRating ?? null,
    tags: Array.isArray(review.tags) ? review.tags : [],
    comment: review.comment || '',
    allowPublicQuote: Boolean(review.allowPublicQuote),
    createdAt: review.createdAt,
  }
}

export const toStaffReviewDto = (review) => {
  const customer =
    review.customerId && typeof review.customerId === 'object' && 'fullName' in review.customerId
      ? {
          _id: review.customerId._id,
          fullName: review.customerId.fullName,
          phone: review.customerId.phone || '',
        }
      : null
  return {
    _id: review._id,
    customer,
    targetType: review.targetType,
    targetId: review.targetId,
    targetName: review.targetName || '',
    resultRating: review.resultRating,
    staffRating: review.staffRating ?? null,
    primaryStaffId: review.primaryStaffId ?? null,
    primaryStaffName: review.primaryStaffName || '',
    primaryStaffRole: review.primaryStaffRole || '',
    supportStaffId: review.supportStaffId ?? null,
    supportStaffName: review.supportStaffName || '',
    supportStaffRating: review.supportStaffRating ?? null,
    tags: Array.isArray(review.tags) ? review.tags : [],
    comment: review.comment || '',
    allowPublicQuote: Boolean(review.allowPublicQuote),
    flaggedLow: Boolean(review.flaggedLow),
    createdAt: review.createdAt,
  }
}

export const loadReviewMapForCustomer = async (customerId, targetType, targetIds = []) => {
  const validIds = targetIds.filter(Boolean)
  if (validIds.length === 0) return new Map()
  const reviews = await CustomerReview.find({
    customerId,
    targetType,
    targetId: { $in: validIds },
  }).lean()
  return new Map(reviews.map((review) => [String(review.targetId), toPortalReviewDto(review)]))
}

// Chỉ trả số lượng và % tiến độ tổng hợp từ Workspace liên kết; tuyệt đối không lộ nội dung thẻ hay bình luận nội bộ
export const loadPublicProgressMap = async (projects = []) => {
  const eligible = projects.filter((project) => project.handover?.publicProgressEnabled !== false)
  if (eligible.length === 0) return new Map()

  const projectIds = eligible.map((p) => p._id)
  const workspaces = await Workspace.find({
    projectId: { $in: projectIds },
    archivedAt: null,
  })
    .select('_id projectId')
    .lean()
  if (workspaces.length === 0) return new Map()

  const wsIds = workspaces.map((ws) => ws._id)
  const wsToProject = new Map(workspaces.map((ws) => [String(ws._id), String(ws.projectId)]))
  const [boards, cards] = await Promise.all([
    Board.find({ workspaceId: { $in: wsIds } })
      .select('workspaceId columns._id columns.isDone')
      .lean(),
    Card.find({ workspaceId: { $in: wsIds } })
      .select('workspaceId columnId completedAt')
      .lean(),
  ])

  const doneColumnIds = new Set()
  for (const board of boards) {
    for (const column of board.columns || []) {
      if (column.isDone) doneColumnIds.add(String(column._id))
    }
  }

  const counters = new Map()
  for (const card of cards) {
    const projectId = wsToProject.get(String(card.workspaceId))
    if (!projectId) continue
    const entry = counters.get(projectId) || { totalCards: 0, doneCards: 0 }
    entry.totalCards += 1
    if (card.completedAt || doneColumnIds.has(String(card.columnId))) {
      entry.doneCards += 1
    }
    counters.set(projectId, entry)
  }

  const result = new Map()
  for (const [projectId, entry] of counters.entries()) {
    const progressPct =
      entry.totalCards > 0 ? Math.round((entry.doneCards / entry.totalCards) * 100) : 0
    result.set(projectId, {
      totalCards: entry.totalCards,
      doneCards: entry.doneCards,
      progressPct,
    })
  }
  return result
}

export const createPortalReview = async ({ req, customer, body }) => {
  const targetType = String(body?.targetType ?? '').toUpperCase()
  const targetId = String(body?.targetId ?? '')

  if (!REVIEW_TARGET_TYPES.includes(targetType)) {
    throw httpError(StatusCodes.BAD_REQUEST, 'Loại đối tượng đánh giá không hợp lệ.')
  }
  if (!mongoose.isValidObjectId(targetId)) {
    throw httpError(StatusCodes.BAD_REQUEST, 'Mã đối tượng đánh giá không hợp lệ.')
  }

  const parsedResult = parseRating(body?.resultRating, {
    required: true,
    label: 'Điểm kết quả thực hiện',
  })
  if (parsedResult.error) throw httpError(StatusCodes.BAD_REQUEST, parsedResult.error)

  const parsedStaff = parseRating(body?.staffRating, {
    required: false,
    label: 'Điểm nhân viên phụ trách',
  })
  if (parsedStaff.error) throw httpError(StatusCodes.BAD_REQUEST, parsedStaff.error)

  const parsedSupport = parseRating(body?.supportStaffRating, {
    required: false,
    label: 'Điểm nhân viên kinh doanh hỗ trợ',
  })
  if (parsedSupport.error) throw httpError(StatusCodes.BAD_REQUEST, parsedSupport.error)

  const comment = typeof body?.comment === 'string' ? body.comment.trim().slice(0, 1000) : ''
  const tags = normalizeReviewTags(body?.tags)
  const allowPublicQuote = Boolean(body?.allowPublicQuote)

  let targetName = ''
  let primaryStaffId = null
  let primaryStaffName = ''
  let primaryStaffRole = ''
  let supportStaffId = null
  let supportStaffName = ''

  if (targetType === 'PROJECT') {
    const project = await Project.findOne({
      _id: targetId,
      customerId: customer._id,
      archivedAt: null,
    })
      .select('projectName status leadId completedLeadId handover')
      .lean()
    if (!project) throw httpError(StatusCodes.NOT_FOUND, 'Không tìm thấy dự án.')
    if (
      project.status !== 'COMPLETED' &&
      project.handover?.acceptanceStatus !== 'ACCEPTED'
    ) {
      throw httpError(
        StatusCodes.BAD_REQUEST,
        'Chỉ có thể đánh giá dự án đã hoàn thành hoặc đã xác nhận nghiệm thu.'
      )
    }
    targetName = project.projectName
    const primaryId = project.completedLeadId || project.leadId
    if (primaryId) {
      const lead = await User.findById(primaryId).select('displayName role').lean()
      if (lead) {
        primaryStaffId = lead._id
        primaryStaffName = lead.displayName || ''
        primaryStaffRole = lead.role || ''
      }
    }
    const customerDoc = await Customer.findById(customer._id)
      .select('supportStaffIds')
      .populate('supportStaffIds', 'displayName role permissions isActive')
      .lean()
    const salesStaff = (customerDoc?.supportStaffIds || []).find(
      (s) =>
        s &&
        typeof s === 'object' &&
        getSupportStaffSlot(s) === 'sales' &&
        String(s._id) !== String(primaryStaffId)
    )
    if (salesStaff) {
      supportStaffId = salesStaff._id
      supportStaffName = salesStaff.displayName || ''
    }
  } else {
    const ticket = await Ticket.findOne({
      _id: targetId,
      customerId: customer._id,
    })
      .select('ticketNumber title status completedBy reviewedBy')
      .lean()
    if (!ticket) throw httpError(StatusCodes.NOT_FOUND, 'Không tìm thấy ticket.')
    if (ticket.status !== 'DONE') {
      throw httpError(
        StatusCodes.BAD_REQUEST,
        'Chỉ có thể đánh giá yêu cầu sau khi đã hoàn thành.'
      )
    }
    targetName = `${ticket.ticketNumber} - ${ticket.title}`
    const primaryId = ticket.completedBy || ticket.reviewedBy
    if (primaryId) {
      const staff = await User.findById(primaryId).select('displayName role').lean()
      if (staff) {
        primaryStaffId = staff._id
        primaryStaffName = staff.displayName || ''
        primaryStaffRole = staff.role || ''
      }
    }
  }

  const finalStaffRating = primaryStaffId ? parsedStaff.value : null
  const finalSupportRating = supportStaffId ? parsedSupport.value : null
  const flaggedLow =
    parsedResult.value <= 2 ||
    (finalStaffRating !== null && finalStaffRating <= 2) ||
    (finalSupportRating !== null && finalSupportRating <= 2)

  let review
  try {
    review = await CustomerReview.create({
      customerId: customer._id,
      targetType,
      targetId,
      targetName,
      resultRating: parsedResult.value,
      staffRating: finalStaffRating,
      primaryStaffId,
      primaryStaffName,
      primaryStaffRole,
      supportStaffId,
      supportStaffName,
      supportStaffRating: finalSupportRating,
      tags,
      comment,
      allowPublicQuote,
      flaggedLow,
    })
  } catch (error) {
    if (error?.code === 11000) {
      throw httpError(StatusCodes.CONFLICT, 'Bạn đã gửi đánh giá cho mục này rồi.')
    }
    throw error
  }

  await recordAuditLog({
    req,
    actorId: null,
    action: 'REVIEW_CREATE',
    targetType: 'CustomerReview',
    targetId: review._id,
    targetName,
    summary: `Khách hàng "${customer.fullName}" đánh giá ${targetType === 'PROJECT' ? 'dự án' : 'ticket'} "${targetName}" (${parsedResult.value}★)`,
    details: {
      targetType,
      targetId,
      resultRating: parsedResult.value,
      staffRating: finalStaffRating,
      supportStaffRating: finalSupportRating,
      flaggedLow,
      tags,
    },
  })

  const notifyPromises = []
  const staffIds = [primaryStaffId, supportStaffId].filter(Boolean)
  if (staffIds.length > 0) {
    const activeStaff = await User.find({ _id: { $in: staffIds }, isActive: true })
      .select('_id')
      .lean()
    if (activeStaff.length > 0) {
      notifyPromises.push(
        notifyUsers(
          activeStaff.map((s) => s._id),
          {
            type: 'REVIEW_RECEIVED',
            title: `Đánh giá mới từ ${customer.fullName} (${parsedResult.value}★)`,
            body: `${targetType === 'PROJECT' ? 'Dự án' : 'Ticket'}: ${targetName}`.slice(0, 280),
            link: '/reviews',
          }
        )
      )
    }
  }
  if (flaggedLow) {
    const admins = await User.find({
      isActive: true,
      $or: [{ role: 'admin' }, { permissions: 'kpi.view_all' }],
    })
      .select('_id')
      .lean()
    if (admins.length > 0) {
      notifyPromises.push(
        notifyUsers(
          admins.map((a) => a._id),
          {
            type: 'REVIEW_LOW_RATING',
            title: `Cảnh báo đánh giá thấp từ ${customer.fullName}`,
            body: `${targetName} · Kết quả ${parsedResult.value}★${finalStaffRating !== null ? ` · Nhân sự ${finalStaffRating}★` : ''}`.slice(0, 280),
            link: '/reviews?flaggedLow=true',
          }
        )
      )
    }
  }
  await Promise.all(notifyPromises)

  return toPortalReviewDto(review)
}

export const buildStaffReviewScopeFilter = (user) => {
  if (user?.role === 'admin' || hasPermission(user, 'kpi.view_all')) return {}
  return {
    $or: [{ primaryStaffId: user._id }, { supportStaffId: user._id }],
  }
}

export const notifyProjectHandover = async (project, deliveredByName) => {
  await notifyCustomer(project.customerId, {
    type: 'PROJECT_HANDOVER',
    title: `Dự án "${project.projectName}" đã sẵn sàng nghiệm thu`,
    body: project.handover?.summary || `${deliveredByName || 'Đội ngũ'} đã gửi kết quả bàn giao. Mời bạn kiểm tra và xác nhận.`,
    link: '/services',
  })
}

export { REVIEW_TAGS }
