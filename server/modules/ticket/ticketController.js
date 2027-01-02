import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Customer from '#models/Customer.js'
import Invoice from '#models/Invoice.js'
import Project from '#models/Project.js'
import { loadInvoiceBalances } from '#services/invoiceBalanceService.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import {
  buildPaginationMeta,
  buildSearchRegex,
  getAsString,
  parsePagination,
  readSearchQuery,
} from '#utils/pagination.js'
import { hasPermission } from '#domain/permissions.js'
import { fail, ok, okPaged } from '#utils/response.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import Ticket, { TICKET_STATUSES, TICKET_TYPES, TERMINAL_TICKET_STATUSES } from './Ticket.js'
import TicketMessage from './TicketMessage.js'
import { toStaffTicketDto, toStaffTicketMessageDto } from './ticketDto.js'
import {
  buildStaffTicketScopeFilter,
  createTicketRecord,
  findInvoiceForTicket,
  isTicketInStaffScope,
  loadTicketMessagesForStaff,
  populateStaffTicketQuery,
  transitionStaffTicketStatus,
} from './ticketService.js'
import { isServiceTicketRequired } from './ticketGuard.js'
import { notifyCustomer } from '#modules/notification/notificationService.js'

const ACTIVE_ONLY_STATUSES = ['OPEN', 'IN_REVIEW', 'NEEDS_INFO', 'APPROVED']

export const getTicketConfig = (req, res) =>
  ok(res, { requireServiceTicket: isServiceTicketRequired() })

export const getEligibleInvoicesForTicket = asyncHandler(async (req, res) => {
  const customerId = getAsString(req.query.customerId)
  if (!mongoose.isValidObjectId(customerId)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Mã khách hàng không hợp lệ.')
  }

  const customer = await Customer.findById(customerId).select('supportStaffIds').lean()
  if (!customer) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng.')
  }

  const hasTicketViewAll = hasPermission(req.user, 'ticket.view_all')
  const isAssignedToCustomer = (customer.supportStaffIds || []).some(
    (id) => String(id) === String(req.user._id)
  )

  const invoiceFilter = {
    customerId: customer._id,
    paymentStatus: { $ne: 'VOID' },
  }

  if (!hasTicketViewAll && !isAssignedToCustomer) {
    const [hasInvoiceLead, hasProjectLead] = await Promise.all([
      Invoice.exists({ customerId: customer._id, leadId: req.user._id }),
      Project.exists({ customerId: customer._id, leadId: req.user._id, archivedAt: null }),
    ])
    if (!hasInvoiceLead && !hasProjectLead) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng.')
    }
    invoiceFilter.leadId = req.user._id
  }

  const invoices = await Invoice.find(invoiceFilter)
    .select('invoiceNumber projectId projectName sourceType issuedAt total paymentStatus')
    .sort({ issuedAt: -1, createdAt: -1, _id: -1 })
    .lean()

  if (invoices.length === 0) return ok(res, [])

  const balances = await loadInvoiceBalances(invoices)
  const payable = []
  for (const invoice of invoices) {
    const balance = Number(balances.get(String(invoice._id)) ?? 0)
    if (invoice.paymentStatus === 'DRAFT' || invoice.paymentStatus === 'UNPAID') {
      payable.push({
        invoice,
        balance: 0,
        paymentKind: 'INVOICE',
        expectedAmount: Math.round(Number(invoice.total ?? 0)),
      })
    } else if (invoice.paymentStatus === 'PAID' && balance > 0) {
      payable.push({
        invoice,
        balance: Math.round(balance),
        paymentKind: 'BALANCE',
        expectedAmount: Math.round(balance),
      })
    }
  }

  if (payable.length === 0) return ok(res, [])

  const pendingTickets = await Ticket.find({
    customerId: customer._id,
    type: 'INVOICE_PAYMENT',
    'payload.invoiceId': { $in: payable.map((entry) => String(entry.invoice._id)) },
    status: { $in: ACTIVE_ONLY_STATUSES },
  })
    .select('_id ticketNumber status payload.invoiceId')
    .sort({ createdAt: -1 })
    .lean()

  const pendingMap = new Map()
  for (const ticket of pendingTickets) {
    const key = String(ticket.payload?.invoiceId || '')
    if (key && !pendingMap.has(key)) {
      pendingMap.set(key, {
        _id: ticket._id,
        ticketNumber: ticket.ticketNumber,
        status: ticket.status,
      })
    }
  }

  return ok(
    res,
    payable.map(({ invoice, balance, paymentKind, expectedAmount }) => ({
      _id: invoice._id,
      invoiceNumber: invoice.invoiceNumber,
      projectId: invoice.projectId,
      projectName: invoice.projectName,
      sourceType: invoice.sourceType,
      issuedAt: invoice.issuedAt,
      total: Number(invoice.total ?? 0),
      paymentStatus: invoice.paymentStatus,
      balance,
      paymentKind,
      expectedAmount,
      pendingPaymentTicket: pendingMap.get(String(invoice._id)) ?? null,
    }))
  )
})

export const getTickets = asyncHandler(async (req, res) => {
  const { all: _ignoredAll, ...safeQuery } = req.query
  const paging = parsePagination(safeQuery, { defaultPageSize: 20 })
  if (paging.error) return fail(res, StatusCodes.BAD_REQUEST, paging.error)

  const search = readSearchQuery(req.query.q)
  if (search.error) return fail(res, StatusCodes.BAD_REQUEST, search.error)

  const scopeFilter = await buildStaffTicketScopeFilter(req.user)
  const conditions = []
  if (Object.keys(scopeFilter).length > 0) conditions.push(scopeFilter)

  const status = getAsString(req.query.status)
  if (status && status !== 'all') {
    if (status === 'active') {
      conditions.push({ status: { $in: ACTIVE_ONLY_STATUSES } })
    } else if (TICKET_STATUSES.includes(status)) {
      conditions.push({ status })
    } else {
      return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái ticket không hợp lệ.')
    }
  }

  const type = getAsString(req.query.type)
  if (type && type !== 'all') {
    if (!TICKET_TYPES.includes(type)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Loại ticket không hợp lệ.')
    }
    conditions.push({ type })
  }

  const customerId = getAsString(req.query.customerId)
  if (customerId) {
    if (!mongoose.isValidObjectId(customerId)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Mã khách hàng không hợp lệ.')
    }
    conditions.push({ customerId })
  }

  const projectId = getAsString(req.query.projectId)
  if (projectId) {
    if (!mongoose.isValidObjectId(projectId)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Mã dự án không hợp lệ.')
    }
    conditions.push({ projectId })
  }

  if (getAsString(req.query.unused) === 'true') {
    conditions.push({ usedAt: null })
    // Loại trừ ticket gia hạn / thêm gói đã xuất hóa đơn (tự động thực thi sau khi thanh toán)
    conditions.push({
      $or: [
        { 'payload.invoiceId': { $exists: false } },
        { 'payload.invoiceId': null },
        { 'payload.invoiceId': '' },
      ],
    })
  }

  const action = getAsString(req.query.action)
  if (action === 'CANCEL' || action === 'UNDO_CANCEL') {
    conditions.push({
      type: 'SERVICE_CANCEL',
      ...(action === 'CANCEL'
        ? {
            $or: [
              { 'payload.action': 'CANCEL' },
              { 'payload.action': { $exists: false } },
              { 'payload.action': null },
            ],
          }
        : { 'payload.action': 'UNDO_CANCEL' }),
    })
  }

  const createdByType = getAsString(req.query.createdByType)
  if (createdByType && createdByType !== 'all') {
    if (!['customer', 'user'].includes(createdByType)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Bộ lọc người tạo không hợp lệ.')
    }
    conditions.push({ createdByType })
  }

  const regex = buildSearchRegex(search.value)
  if (regex) {
    const matchingCustomers = await Customer.find({ fullName: regex }).select('_id').lean()
    const or = [{ ticketNumber: regex }, { title: regex }, { description: regex }]
    if (matchingCustomers.length > 0) {
      or.push({ customerId: { $in: matchingCustomers.map((c) => c._id) } })
    }
    conditions.push({ $or: or })
  }

  const filter = conditions.length > 1 ? { $and: conditions } : conditions[0] || {}
  const listQuery = populateStaffTicketQuery(Ticket.find(filter)).sort({
    lastActivityAt: -1,
    _id: -1,
  })
  if (!paging.all) listQuery.skip(paging.skip).limit(paging.pageSize)

  const [tickets, total] = await Promise.all([listQuery.lean(), Ticket.countDocuments(filter)])
  return okPaged(res, tickets.map((t) => toStaffTicketDto(t)), buildPaginationMeta(paging, total))
})

export const getTicketById = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy ticket')
  }

  const ticket = await populateStaffTicketQuery(Ticket.findById(req.params.id)).lean()
  if (!ticket || !(await isTicketInStaffScope(req.user, ticket))) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy ticket')
  }

  const messages = await loadTicketMessagesForStaff(ticket._id)
  return ok(res, toStaffTicketDto(ticket, messages))
})

export const createTicketOnBehalf = asyncHandler(async (req, res) => {
  const {
    type = 'OTHER',
    customerId,
    projectId,
    title,
    description = '',
    changes,
    payload,
  } = req.body ?? {}

  if (!TICKET_TYPES.includes(type)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Loại ticket không hợp lệ.')
  }
  if (typeof title !== 'string' || !title.trim()) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng nhập tiêu đề yêu cầu.')
  }
  if (typeof description !== 'string') {
    return fail(res, StatusCodes.BAD_REQUEST, 'Nội dung mô tả không hợp lệ.')
  }

  if (!mongoose.isValidObjectId(customerId)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Khách hàng không hợp lệ.')
  }
  const customer = await Customer.findById(customerId)
  if (!customer) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng.')
  }

  const isAssignedToCustomer = (customer.supportStaffIds || []).some(
    (id) => String(id) === String(req.user._id)
  )
  const hasTicketViewAll = hasPermission(req.user, 'ticket.view_all')
  let invoice = null
  if (!hasTicketViewAll && !isAssignedToCustomer) {
    // Kiểm tra quyền trên khách / dự án trước để không lộ việc hóa đơn có tồn tại cho người ngoài phạm vi
    const isLeadOfProject =
      projectId &&
      mongoose.isValidObjectId(projectId) &&
      (await Project.exists({
        _id: projectId,
        customerId: customer._id,
        leadId: req.user._id,
        archivedAt: null,
      }))
    let isLeadOfInvoice = false
    if (type === 'INVOICE_PAYMENT' && mongoose.isValidObjectId(payload?.invoiceId)) {
      invoice = await Invoice.findOne({
        _id: payload.invoiceId,
        customerId: customer._id,
        leadId: req.user._id,
      }).lean()
      isLeadOfInvoice = Boolean(invoice)
    }
    if (!isLeadOfProject && !isLeadOfInvoice) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng.')
    }
  }

  if (type === 'INVOICE_PAYMENT' && !invoice) {
    invoice = await findInvoiceForTicket({ customerId: customer._id, rawPayload: payload })
  }

  let project = null
  if (type === 'INVOICE_PAYMENT') {
    if (projectId && String(projectId) !== String(invoice.projectId)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Dự án không khớp với hóa đơn đã chọn.')
    }
    project = await Project.findOne({ _id: invoice.projectId, customerId: customer._id }).lean()
  } else if (type === 'PROJECT_CREATE' && projectId) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Ticket tạo dự án mới không được gắn sẵn dự án cũ.')
  } else if (
    ['PROJECT_CANCEL', 'SERVICE_ADD', 'SERVICE_RENEW', 'SERVICE_CANCEL'].includes(type) &&
    !projectId
  ) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      type === 'PROJECT_CANCEL'
        ? 'Vui lòng chọn dự án cần yêu cầu hủy.'
        : 'Vui lòng chọn dự án liên quan cho yêu cầu dịch vụ.'
    )
  } else if (projectId) {
    if (!mongoose.isValidObjectId(projectId)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Dự án không hợp lệ.')
    }
    project = await Project.findOne({
      _id: projectId,
      customerId: customer._id,
      archivedAt: null,
    }).lean()
    if (!project) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy dự án thuộc khách hàng này.')
    }
  }

  const ticket = await createTicketRecord({
    req,
    type,
    customer,
    project,
    invoice,
    title,
    description,
    rawChanges: changes,
    rawPayload: payload,
    createdByType: 'user',
    actorUser: req.user,
  })

  const populated = await populateStaffTicketQuery(Ticket.findById(ticket._id)).lean()
  const messages = await loadTicketMessagesForStaff(ticket._id)
  return ok(res, toStaffTicketDto(populated, messages), StatusCodes.CREATED)
})

export const updateTicketStatus = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy ticket')
  }

  const { status, reason, reviewNote } = req.body ?? {}
  if (!TICKET_STATUSES.includes(status)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái ticket không hợp lệ.')
  }

  const id = await transitionStaffTicketStatus({
    req,
    ticketId: req.params.id,
    nextStatus: status,
    reason,
    reviewNote,
  })

  const populated = await populateStaffTicketQuery(Ticket.findById(id)).lean()
  if (!hasPermission(req.user, 'ticket.view')) {
    return ok(res, {
      _id: populated._id,
      ticketNumber: populated.ticketNumber,
      type: populated.type,
      status: populated.status,
      reviewedBy: populated.reviewedBy
        ? {
            _id: populated.reviewedBy._id,
            displayName: populated.reviewedBy.displayName || populated.reviewedBy.username || '',
            role: populated.reviewedBy.role,
          }
        : null,
      reviewedAt: populated.reviewedAt ?? null,
      completedAt: populated.completedAt ?? null,
      closedReason: populated.closedReason || '',
      lastActivityAt: populated.lastActivityAt,
    })
  }
  const messages = await loadTicketMessagesForStaff(id)
  return ok(res, toStaffTicketDto(populated, messages))
})

export const addStaffTicketMessage = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy ticket')
  }

  const ticket = await Ticket.findById(req.params.id)
  if (!ticket || !(await isTicketInStaffScope(req.user, ticket))) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy ticket')
  }

  const { body, isInternalNote = false } = req.body ?? {}
  if (typeof isInternalNote !== 'boolean') {
    return fail(res, StatusCodes.BAD_REQUEST, 'Cờ ghi chú nội bộ không hợp lệ.')
  }
  if (typeof body !== 'string' || !body.trim()) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng nhập nội dung tin nhắn.')
  }
  if (body.trim().length > 4000) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Nội dung tin nhắn tối đa 4000 ký tự.')
  }

  if (!isInternalNote && TERMINAL_TICKET_STATUSES.includes(ticket.status)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Ticket đã kết thúc, chỉ có thể thêm ghi chú nội bộ.')
  }

  let message
  await mongoose.connection.transaction(async (session) => {
    const [created] = await TicketMessage.create(
      [
        {
          ticketId: ticket._id,
          authorType: 'user',
          authorUserId: req.user._id,
          authorName: req.user.displayName,
          body: body.trim(),
          isInternalNote,
        },
      ],
      { session }
    )
    message = created
    ticket.lastActivityAt = new Date()
    await ticket.save({ session })
  })

  await recordAuditLog({
    req,
    action: 'TICKET_MESSAGE',
    targetType: 'Ticket',
    targetId: ticket._id,
    targetName: `${ticket.ticketNumber} - ${ticket.title}`,
    summary: isInternalNote
      ? `Thêm ghi chú nội bộ vào ticket ${ticket.ticketNumber}`
      : `Trả lời ticket ${ticket.ticketNumber}`,
    details: { ticketNumber: ticket.ticketNumber, isInternalNote },
  })

  const populatedMsg = await TicketMessage.findById(message._id)
    .populate('authorUserId', 'displayName role')
    .lean()

  if (!isInternalNote) {
    await notifyCustomer(ticket.customerId, {
      type: 'TICKET_MESSAGE',
      title: `Phản hồi mới trên ${ticket.ticketNumber}`,
      body: body.trim(),
      link: `/tickets/${ticket._id}`,
    })
  }

  return ok(res, toStaffTicketMessageDto(populatedMsg), StatusCodes.CREATED)
})
