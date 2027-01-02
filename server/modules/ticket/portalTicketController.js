import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Project from '#models/Project.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import {
  buildPaginationMeta,
  buildSearchRegex,
  getAsString,
  parsePagination,
  readSearchQuery,
} from '#utils/pagination.js'
import { fail, ok, okPaged } from '#utils/response.js'
import { httpError } from './ticketConstants.js'
import Ticket, { TICKET_STATUSES, TICKET_TYPES, TERMINAL_TICKET_STATUSES } from './Ticket.js'
import TicketMessage from './TicketMessage.js'
import { toPortalTicketDto, toPortalTicketMessageDto } from './ticketDto.js'
import {
  createTicketRecord,
  findInvoiceForTicket,
  loadTicketMessagesForPortal,
  populatePortalTicketQuery,
  validateInvoicePaymentPayload,
  validateProfileChangePayload,
} from './ticketService.js'
import {
  findTicketStaffRecipients,
  notifyUsers,
} from '#modules/notification/notificationService.js'
import { loadReviewMapForCustomer } from '#modules/review/reviewService.js'

const CUSTOMER_CREATABLE_TYPES = new Set([
  'PROFILE_CHANGE',
  'PROJECT_CREATE',
  'PROJECT_CANCEL',
  'SERVICE_ADD',
  'SERVICE_RENEW',
  'SERVICE_CANCEL',
  'INVOICE_PAYMENT',
  'OTHER',
])

export const getPortalTickets = asyncHandler(async (req, res) => {
  const { all: _ignoredAll, ...safeQuery } = req.query
  const paging = parsePagination(safeQuery, { defaultPageSize: 20 })
  if (paging.error) return fail(res, StatusCodes.BAD_REQUEST, paging.error)

  const search = readSearchQuery(req.query.q)
  if (search.error) return fail(res, StatusCodes.BAD_REQUEST, search.error)

  const conditions = [{ customerId: req.customer._id }]

  const status = getAsString(req.query.status)
  if (status && status !== 'all') {
    if (!TICKET_STATUSES.includes(status)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái ticket không hợp lệ.')
    }
    conditions.push({ status })
  }

  const type = getAsString(req.query.type)
  if (type && type !== 'all') {
    if (!TICKET_TYPES.includes(type)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Loại ticket không hợp lệ.')
    }
    conditions.push({ type })
  }

  const regex = buildSearchRegex(search.value)
  if (regex) {
    conditions.push({
      $or: [{ ticketNumber: regex }, { title: regex }, { description: regex }],
    })
  }

  const filter = conditions.length > 1 ? { $and: conditions } : conditions[0]
  const listQuery = populatePortalTicketQuery(Ticket.find(filter)).sort({
    lastActivityAt: -1,
    _id: -1,
  })
  if (!paging.all) listQuery.skip(paging.skip).limit(paging.pageSize)

  const [tickets, total] = await Promise.all([listQuery.lean(), Ticket.countDocuments(filter)])
  return okPaged(res, tickets.map((t) => toPortalTicketDto(t)), buildPaginationMeta(paging, total))
})

export const getPortalTicketById = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy ticket')
  }

  const ticket = await populatePortalTicketQuery(
    Ticket.findOne({ _id: req.params.id, customerId: req.customer._id })
  ).lean()
  if (!ticket) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy ticket')
  }

  const [messages, reviewMap] = await Promise.all([
    loadTicketMessagesForPortal(ticket._id),
    loadReviewMapForCustomer(req.customer._id, 'TICKET', [ticket._id]),
  ])
  return ok(res, {
    ...toPortalTicketDto(ticket, messages),
    review: reviewMap.get(String(ticket._id)) ?? null,
  })
})

export const createPortalTicket = asyncHandler(async (req, res) => {
  const { type = 'OTHER', projectId, title, description = '', changes, payload } = req.body ?? {}

  if (!CUSTOMER_CREATABLE_TYPES.has(type)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Loại yêu cầu này chưa được hỗ trợ.')
  }
  if (typeof title !== 'string' || !title.trim()) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng nhập tiêu đề yêu cầu.')
  }
  if (typeof description !== 'string') {
    return fail(res, StatusCodes.BAD_REQUEST, 'Nội dung mô tả không hợp lệ.')
  }

  let project = null
  let invoice = null
  if (type === 'INVOICE_PAYMENT') {
    invoice = await findInvoiceForTicket({ customerId: req.customer._id, rawPayload: payload })
    if (projectId && String(projectId) !== String(invoice.projectId)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Dự án không khớp với hóa đơn đã chọn.')
    }
    project = await Project.findOne({ _id: invoice.projectId, customerId: req.customer._id }).lean()
  } else if (type === 'PROJECT_CREATE' && projectId) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Yêu cầu tạo dự án mới không gắn với dự án cũ.')
  } else if (
    ['PROJECT_CANCEL', 'SERVICE_ADD', 'SERVICE_RENEW', 'SERVICE_CANCEL'].includes(type) &&
    !projectId
  ) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      type === 'PROJECT_CANCEL'
        ? 'Vui lòng chọn dự án cần yêu cầu hủy.'
        : 'Vui lòng chọn dự án cần thay đổi gói dịch vụ.'
    )
  } else if (projectId) {
    if (!mongoose.isValidObjectId(projectId)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Dự án không hợp lệ.')
    }
    project = await Project.findOne({
      _id: projectId,
      customerId: req.customer._id,
      archivedAt: null,
    }).lean()
    if (!project) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án của bạn.')
    }
  }

  const ticket = await createTicketRecord({
    req,
    type,
    customer: req.customer,
    project,
    invoice,
    title,
    description,
    rawChanges: changes,
    rawPayload: payload,
    createdByType: 'customer',
    actorCustomer: req.customer,
  })

  const populated = await populatePortalTicketQuery(Ticket.findById(ticket._id)).lean()
  const messages = await loadTicketMessagesForPortal(ticket._id)
  return ok(res, toPortalTicketDto(populated, messages), StatusCodes.CREATED)
})

// Cho phép khách cập nhật lại thông tin đề xuất khi ticket đang ở trạng thái OPEN hoặc NEEDS_INFO
export const updatePortalTicket = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy ticket')
  }

  const ticket = await Ticket.findOne({ _id: req.params.id, customerId: req.customer._id })
  if (!ticket) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy ticket')
  }
  if (!['OPEN', 'NEEDS_INFO'].includes(ticket.status)) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      'Chỉ có thể chỉnh sửa yêu cầu khi đang chờ tiếp nhận hoặc chờ bổ sung thông tin.'
    )
  }

  const { title, description, changes, payload } = req.body ?? {}
  if (title !== undefined) {
    if (typeof title !== 'string' || !title.trim()) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Tiêu đề không được để trống.')
    }
    ticket.title = title.trim()
  }
  if (description !== undefined) {
    if (typeof description !== 'string') {
      return fail(res, StatusCodes.BAD_REQUEST, 'Nội dung mô tả không hợp lệ.')
    }
    ticket.description = description.trim()
  }
  if (ticket.type === 'PROFILE_CHANGE' && changes !== undefined) {
    ticket.payload = await validateProfileChangePayload({
      customer: req.customer,
      rawChanges: changes,
    })
  }
  if (ticket.type === 'INVOICE_PAYMENT' && payload !== undefined) {
    const invoice = await findInvoiceForTicket({
      customerId: req.customer._id,
      rawPayload: { invoiceId: ticket.payload?.invoiceId },
    })
    ticket.payload = await validateInvoicePaymentPayload({
      invoice,
      rawPayload: { ...payload, invoiceId: String(invoice._id) },
      excludeTicketId: ticket._id,
    })
  } else if (
    payload !== undefined &&
    ['PROJECT_CREATE', 'PROJECT_CANCEL', 'SERVICE_ADD', 'SERVICE_RENEW', 'SERVICE_CANCEL'].includes(
      ticket.type
    )
  ) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      'Không hỗ trợ sửa danh sách gói/cấu hình trực tiếp trên yêu cầu này. Vui lòng hủy yêu cầu và gửi yêu cầu mới (hoặc bổ sung ghi chú).'
    )
  }

  const prevStatus = ticket.status
  if (prevStatus === 'NEEDS_INFO') {
    ticket.status = 'IN_REVIEW'
  }
  ticket.lastActivityAt = new Date()
  await mongoose.connection.transaction(async (session) => {
    await ticket.save({ session })
    if (prevStatus === 'NEEDS_INFO') {
      await TicketMessage.create(
        [
          {
            ticketId: ticket._id,
            authorType: 'system',
            authorName: 'Hệ thống',
            body: 'Khách hàng đã cập nhật bổ sung thông tin cho yêu cầu.',
            isInternalNote: false,
          },
        ],
        { session }
      )
    }
  })

  await recordAuditLog({
    req,
    actorId: null,
    action: 'TICKET_UPDATE',
    targetType: 'Ticket',
    targetId: ticket._id,
    targetName: `${ticket.ticketNumber} - ${ticket.title}`,
    summary: `Khách hàng cập nhật ticket ${ticket.ticketNumber}`,
    details: {
      ticketNumber: ticket.ticketNumber,
      type: ticket.type,
      from: prevStatus,
      to: ticket.status,
    },
  })

  const populated = await populatePortalTicketQuery(Ticket.findById(ticket._id)).lean()
  const messages = await loadTicketMessagesForPortal(ticket._id)

  const staffRecipients = await findTicketStaffRecipients({
    ticket,
    includeProfileApprovers: ['PROFILE_CHANGE', 'PROJECT_CREATE', 'PROJECT_CANCEL'].includes(
      ticket.type
    ),
    includeInvoiceApprovers: ticket.type === 'INVOICE_PAYMENT',
  })
  await notifyUsers(staffRecipients, {
    type: 'TICKET_STATUS',
    title: `${req.customer.fullName} đã cập nhật ${ticket.ticketNumber}`,
    body: ticket.title,
    link: `/tickets/${ticket._id}`,
  })

  return ok(res, toPortalTicketDto(populated, messages))
})

export const addPortalTicketMessage = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy ticket')
  }

  const ticket = await Ticket.findOne({ _id: req.params.id, customerId: req.customer._id })
  if (!ticket) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy ticket')
  }
  if (TERMINAL_TICKET_STATUSES.includes(ticket.status)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Ticket đã kết thúc, không thể gửi thêm tin nhắn.')
  }

  const { body, isInternalNote } = req.body ?? {}
  if (isInternalNote === true) {
    return fail(res, StatusCodes.FORBIDDEN, 'Không được phép tạo ghi chú nội bộ.')
  }
  if (typeof body !== 'string' || !body.trim()) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng nhập nội dung tin nhắn.')
  }
  if (body.trim().length > 4000) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Nội dung tin nhắn tối đa 4000 ký tự.')
  }

  let message
  await mongoose.connection.transaction(async (session) => {
    const [created] = await TicketMessage.create(
      [
        {
          ticketId: ticket._id,
          authorType: 'customer',
          authorCustomerId: req.customer._id,
          authorName: req.customer.fullName,
          body: body.trim(),
          isInternalNote: false,
        },
      ],
      { session }
    )
    message = created
    if (ticket.status === 'NEEDS_INFO') {
      ticket.status = 'IN_REVIEW'
    }
    ticket.lastActivityAt = new Date()
    await ticket.save({ session })
  })

  const populatedMsg = await TicketMessage.findById(message._id)
    .populate('authorCustomerId', 'fullName')
    .lean()

  const staffRecipients = await findTicketStaffRecipients({
    ticket,
    includeProfileApprovers: ['PROFILE_CHANGE', 'PROJECT_CREATE', 'PROJECT_CANCEL'].includes(
      ticket.type
    ),
    includeInvoiceApprovers: ticket.type === 'INVOICE_PAYMENT',
  })
  await notifyUsers(staffRecipients, {
    type: 'TICKET_MESSAGE',
    title: `${req.customer.fullName} phản hồi ${ticket.ticketNumber}`,
    body: body.trim(),
    link: `/tickets/${ticket._id}`,
  })

  return ok(res, toPortalTicketMessageDto(populatedMsg), StatusCodes.CREATED)
})

export const cancelPortalTicket = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy ticket')
  }

  const ticket = await Ticket.findOne({ _id: req.params.id, customerId: req.customer._id })
  if (!ticket) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy ticket')
  }

  if (TERMINAL_TICKET_STATUSES.includes(ticket.status)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Ticket đã kết thúc.')
  }
  if (ticket.usedAt || ticket.status === 'APPROVED') {
    return fail(res, StatusCodes.CONFLICT, 'Yêu cầu đã được duyệt, không thể rút lại.')
  }

  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : ''
  const prevStatus = ticket.status
  const closedReason = reason || 'Khách hàng rút yêu cầu'
  const lastActivityAt = new Date()
  let cancelledTicket = null

  try {
    await mongoose.connection.transaction(async (session) => {
      cancelledTicket = await Ticket.findOneAndUpdate(
        {
          _id: ticket._id,
          customerId: req.customer._id,
          __v: ticket.__v,
          usedAt: null,
          status: { $in: ['OPEN', 'IN_REVIEW', 'NEEDS_INFO'] },
        },
        {
          $set: {
            status: 'CANCELLED',
            closedReason,
            lastActivityAt,
          },
          $inc: { __v: 1 },
        },
        { session, returnDocument: 'after' }
      )
      if (!cancelledTicket) {
        throw httpError(StatusCodes.CONFLICT, 'Yêu cầu vừa được xử lý, vui lòng tải lại trang.')
      }
      await TicketMessage.create(
        [
          {
            ticketId: ticket._id,
            authorType: 'system',
            authorName: 'Hệ thống',
            body: reason ? `Khách hàng đã rút yêu cầu. Lý do: ${reason}` : 'Khách hàng đã rút yêu cầu.',
            isInternalNote: false,
          },
        ],
        { session }
      )
    })
  } catch (error) {
    if (error?.name === 'VersionError' || error?.code === 112) {
      return fail(res, StatusCodes.CONFLICT, 'Yêu cầu vừa được xử lý, vui lòng tải lại trang.')
    }
    throw error
  }

  await recordAuditLog({
    req,
    actorId: null,
    action: 'TICKET_CANCEL',
    targetType: 'Ticket',
    targetId: ticket._id,
    targetName: `${ticket.ticketNumber} - ${ticket.title}`,
    summary: `Khách hàng rút ticket ${ticket.ticketNumber}`,
    reason: cancelledTicket.closedReason,
    details: {
      ticketNumber: ticket.ticketNumber,
      type: ticket.type,
      from: prevStatus,
      to: 'CANCELLED',
    },
  })

  const populated = await populatePortalTicketQuery(Ticket.findById(ticket._id)).lean()
  const messages = await loadTicketMessagesForPortal(ticket._id)

  const staffRecipients = await findTicketStaffRecipients({
    ticket,
    includeProfileApprovers: ['PROFILE_CHANGE', 'PROJECT_CREATE', 'PROJECT_CANCEL'].includes(
      ticket.type
    ),
    includeInvoiceApprovers: ticket.type === 'INVOICE_PAYMENT',
  })
  await notifyUsers(staffRecipients, {
    type: 'TICKET_STATUS',
    title: `${req.customer.fullName} đã rút ${ticket.ticketNumber}`,
    body: cancelledTicket.closedReason,
    link: `/tickets/${ticket._id}`,
  })

  return ok(res, toPortalTicketDto(populated, messages))
})
