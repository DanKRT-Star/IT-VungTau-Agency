import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import {
  findTicketStaffRecipients,
  notifyCustomer,
  notifyUsers,
} from '#modules/notification/notificationService.js'
import PaymentIntent from '#modules/payment/PaymentIntent.js'
import { closePendingPaymentTickets } from './ticketPaymentClosure.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { lockInvoice } from '#domain/invoiceLock.js'
import { hasPermission } from '#domain/permissions.js'
import {
  EXECUTION_TICKET_TYPES,
  TICKET_STATUS_LABELS,
  TICKET_STATUS_TRANSITIONS,
  httpError,
} from './ticketConstants.js'
import {
  approveDeferredServiceTicket,
  approveInvoicePaymentTicket,
  approveProfileChangeTicket,
  approveProjectCancelTicket,
} from './ticketApprovalService.js'
import {
  buildStaffTicketScopeFilter,
  canApproveOrRejectTicket,
  isTicketInStaffScope,
  loadTicketMessagesForPortal,
  loadTicketMessagesForStaff,
  populatePortalTicketQuery,
  populateStaffTicketQuery,
} from './ticketScope.js'
import {
  findInvoiceForTicket,
  validateInvoicePaymentPayload,
  validateProfileChangePayload,
  validateServiceTicketPayload,
} from './ticketValidators.js'
import Ticket, { TERMINAL_TICKET_STATUSES, makeTicketNumber } from './Ticket.js'
import TicketMessage from './TicketMessage.js'

export {
  TICKET_STATUS_LABELS,
  TICKET_STATUS_TRANSITIONS,
  buildStaffTicketScopeFilter,
  canApproveOrRejectTicket,
  findInvoiceForTicket,
  isTicketInStaffScope,
  loadTicketMessagesForPortal,
  loadTicketMessagesForStaff,
  populatePortalTicketQuery,
  populateStaffTicketQuery,
  validateInvoicePaymentPayload,
  validateProfileChangePayload,
  validateServiceTicketPayload,
}

export const createTicketRecord = async ({
  req,
  type,
  customer,
  project = null,
  invoice = null,
  title,
  description = '',
  rawChanges = null,
  rawPayload = null,
  createdByType,
  actorUser = null,
  actorCustomer = null,
}) => {
  let payload = null
  if (type === 'PROFILE_CHANGE') {
    payload = await validateProfileChangePayload({ customer, rawChanges })
  } else if (type === 'INVOICE_PAYMENT') {
    const targetInvoice =
      invoice || (await findInvoiceForTicket({ customerId: customer._id, rawPayload }))
    payload = await validateInvoicePaymentPayload({ invoice: targetInvoice, rawPayload })
  } else if (
    type === 'PROJECT_CREATE' ||
    type === 'PROJECT_CANCEL' ||
    type === 'SERVICE_ADD' ||
    type === 'SERVICE_RENEW' ||
    type === 'SERVICE_CANCEL'
  ) {
    payload = await validateServiceTicketPayload({ type, project, rawPayload })
  }

  const now = new Date()
  const docId = new mongoose.Types.ObjectId()
  const ticketNumber = makeTicketNumber(docId, now)

  const ticket = new Ticket({
    _id: docId,
    ticketNumber,
    type,
    customerId: customer._id,
    projectId: project?._id ?? null,
    title: title.trim(),
    description: description.trim(),
    payload,
    createdByType,
    createdByUserId: createdByType === 'user' ? actorUser._id : null,
    createdByCustomerId: createdByType === 'customer' ? actorCustomer._id : null,
    status: 'OPEN',
    lastActivityAt: now,
  })

  try {
    await ticket.save()
  } catch (error) {
    if (error?.code === 11000 && type === 'INVOICE_PAYMENT') {
      throw httpError(
        StatusCodes.CONFLICT,
        'Hóa đơn này đã có yêu cầu thanh toán đang chờ xử lý.'
      )
    }
    throw error
  }

  await recordAuditLog({
    req,
    actorId: createdByType === 'user' ? actorUser._id : null,
    action: 'TICKET_CREATE',
    targetType: 'Ticket',
    targetId: ticket._id,
    targetName: `${ticket.ticketNumber} - ${ticket.title}`,
    summary:
      createdByType === 'user'
        ? `Tạo ticket hộ khách "${customer.fullName}": ${ticket.title}`
        : `Khách hàng "${customer.fullName}" tạo ticket: ${ticket.title}`,
    details: {
      ticketNumber: ticket.ticketNumber,
      type: ticket.type,
      customerId: customer._id,
      projectId: project?._id ?? null,
      createdByType,
    },
  })

  const needsProfileApprover =
    ticket.type === 'PROFILE_CHANGE' ||
    ticket.type === 'PROJECT_CREATE' ||
    ticket.type === 'PROJECT_CANCEL'
  const needsInvoiceApprover = ticket.type === 'INVOICE_PAYMENT'
  const staffRecipients = await findTicketStaffRecipients({
    ticket,
    customer,
    project,
    includeProfileApprovers: needsProfileApprover,
    includeInvoiceApprovers: needsInvoiceApprover,
    invoiceLeadId: invoice?.leadId ?? null,
    excludeUserId: createdByType === 'user' ? actorUser?._id : null,
  })
  await notifyUsers(staffRecipients, {
    type: 'TICKET_CREATED',
    title:
      createdByType === 'user'
        ? `Ticket mới ${ticket.ticketNumber} (${actorUser?.displayName || 'Nhân viên'} tạo hộ)`
        : `Ticket mới ${ticket.ticketNumber} từ ${customer.fullName}`,
    body: ticket.title,
    link: `/tickets/${ticket._id}`,
  })
  if (createdByType === 'user') {
    await notifyCustomer(customer._id, {
      type: 'TICKET_CREATED',
      title: `Đã tạo yêu cầu ${ticket.ticketNumber}`,
      body: ticket.title,
      link: `/tickets/${ticket._id}`,
    })
  }

  return ticket
}

export const transitionStaffTicketStatus = async ({
  req,
  ticketId,
  nextStatus,
  reason = '',
  reviewNote = '',
}) => {
  const ticket = await Ticket.findById(ticketId)
  if (!ticket) throw httpError(StatusCodes.NOT_FOUND, 'Không tìm thấy ticket')

  if (!(await isTicketInStaffScope(req.user, ticket))) {
    throw httpError(StatusCodes.NOT_FOUND, 'Không tìm thấy ticket')
  }

  if (TERMINAL_TICKET_STATUSES.includes(ticket.status)) {
    throw httpError(StatusCodes.BAD_REQUEST, 'Ticket đã kết thúc, không thể đổi trạng thái.')
  }

  if (ticket.status === nextStatus) {
    throw httpError(StatusCodes.BAD_REQUEST, 'Ticket đã ở trạng thái này.')
  }

  if (!TICKET_STATUS_TRANSITIONS[ticket.status]?.includes(nextStatus)) {
    throw httpError(
      StatusCodes.BAD_REQUEST,
      `Không thể chuyển trạng thái từ "${TICKET_STATUS_LABELS[ticket.status]}" sang "${TICKET_STATUS_LABELS[nextStatus]}".`
    )
  }

  const trimmedReason = String(reason || '').trim()
  const trimmedNote = String(reviewNote || '').trim()
  const effectiveReason = trimmedReason || trimmedNote

  if (['NEEDS_INFO', 'REJECTED', 'CANCELLED'].includes(nextStatus) && !effectiveReason) {
    throw httpError(StatusCodes.BAD_REQUEST, 'Vui lòng nhập lý do / nội dung yêu cầu.')
  }

  if (
    nextStatus === 'APPROVED' ||
    nextStatus === 'REJECTED' ||
    (ticket.status === 'APPROVED' && nextStatus === 'CANCELLED')
  ) {
    const authCheck = await canApproveOrRejectTicket(req.user, ticket)
    if (!authCheck.ok) {
      throw httpError(authCheck.status, authCheck.message)
    }
  } else if (!hasPermission(req.user, 'ticket.manage')) {
    throw httpError(StatusCodes.FORBIDDEN, 'Bạn không có quyền xử lý ticket này.')
  }

  if (
    nextStatus === 'DONE' &&
    (EXECUTION_TICKET_TYPES.has(ticket.type) || ticket.type === 'INVOICE_PAYMENT')
  ) {
    throw httpError(
      StatusCodes.BAD_REQUEST,
      ticket.type === 'INVOICE_PAYMENT'
        ? 'Ticket thanh toán hóa đơn sẽ tự động hoàn thành khi được duyệt xác nhận thanh toán.'
        : ticket.type === 'PROJECT_CANCEL'
          ? 'Ticket hủy dự án sẽ tự động hoàn thành khi được duyệt hủy dự án.'
          : ticket.type === 'SERVICE_RENEW' || ticket.type === 'SERVICE_ADD'
            ? 'Ticket gia hạn / thêm gói sẽ tự động hoàn thành sau khi hóa đơn được thanh toán.'
            : 'Ticket dự án / dịch vụ chỉ tự động hoàn thành khi thực thi thao tác tương ứng.'
    )
  }

  if (nextStatus === 'CANCELLED' && ticket.usedAt) {
    throw httpError(StatusCodes.CONFLICT, 'Ticket đã được sử dụng để thực thi thao tác, không thể hủy.')
  }

  const now = new Date()

  if (
    nextStatus === 'APPROVED' &&
    (ticket.type === 'SERVICE_RENEW' || ticket.type === 'SERVICE_ADD')
  ) {
    return approveDeferredServiceTicket({ req, ticket, now, trimmedNote, effectiveReason })
  }

  if (nextStatus === 'APPROVED' && ticket.type === 'INVOICE_PAYMENT') {
    return approveInvoicePaymentTicket({ req, ticket, now, trimmedNote, effectiveReason })
  }

  if (nextStatus === 'APPROVED' && ticket.type === 'PROJECT_CANCEL') {
    return approveProjectCancelTicket({ req, ticket, now, trimmedNote, effectiveReason })
  }

  if (nextStatus === 'APPROVED' && ticket.type === 'PROFILE_CHANGE') {
    return approveProfileChangeTicket({ req, ticket, now, trimmedNote, effectiveReason })
  }

  const prevStatus = ticket.status
  ticket.status = nextStatus
  ticket.lastActivityAt = now

  if (nextStatus === 'APPROVED') {
    ticket.reviewedBy = req.user._id
    ticket.reviewedAt = now
    if (trimmedNote) ticket.reviewNote = trimmedNote
  } else if (nextStatus === 'DONE') {
    ticket.completedBy = req.user._id
    ticket.completedAt = now
    if (!ticket.usedAt) ticket.usedAt = now
    if (trimmedNote) ticket.reviewNote = trimmedNote
  } else if (nextStatus === 'REJECTED') {
    ticket.reviewedBy = req.user._id
    ticket.reviewedAt = now
    ticket.closedReason = effectiveReason
    if (trimmedNote) ticket.reviewNote = trimmedNote
  } else if (nextStatus === 'CANCELLED') {
    ticket.closedReason = effectiveReason
  } else if (nextStatus === 'NEEDS_INFO') {
    ticket.reviewNote = effectiveReason
  }

  const systemMessages = {
    NEEDS_INFO: `Yêu cầu bổ sung thông tin: ${effectiveReason}`,
    APPROVED: trimmedNote ? `Ticket đã được duyệt. Ghi chú: ${trimmedNote}` : 'Ticket đã được duyệt.',
    DONE: trimmedNote ? `Ticket đã hoàn thành. Ghi chú: ${trimmedNote}` : 'Ticket đã hoàn thành.',
    REJECTED: `Ticket đã bị từ chối. Lý do: ${effectiveReason}`,
    CANCELLED: `Ticket đã được hủy. Lý do: ${effectiveReason}`,
  }

  await mongoose.connection.transaction(async (session) => {
    // Hủy ticket SERVICE_RENEW / SERVICE_ADD đã xuất hóa đơn nhưng chưa thanh toán -> hủy luôn hóa đơn đi kèm
    if (
      nextStatus === 'CANCELLED' &&
      (ticket.type === 'SERVICE_RENEW' || ticket.type === 'SERVICE_ADD') &&
      ticket.payload?.invoiceId &&
      mongoose.isValidObjectId(ticket.payload.invoiceId)
    ) {
      const linkedInvoice = await lockInvoice(ticket.payload.invoiceId, session, {
        customerId: ticket.customerId,
      })
      if (linkedInvoice) {
        if (linkedInvoice.appliedAt || linkedInvoice.paymentStatus === 'PAID') {
          throw httpError(
            StatusCodes.CONFLICT,
            'Hóa đơn của ticket này đã được thanh toán, không thể hủy ticket.'
          )
        }
        if (!linkedInvoice.voidedPermanently) {
          linkedInvoice.statusBeforeVoid = null
          linkedInvoice.paymentStatus = 'VOID'
          linkedInvoice.voidedAt = linkedInvoice.voidedAt || now
          linkedInvoice.voidedPermanently = true
          linkedInvoice.pendingAction = null
          linkedInvoice.$locals.allowProjectCorrection = true
          await linkedInvoice.save({ session })
          await PaymentIntent.updateMany(
            { invoiceId: linkedInvoice._id, status: 'PENDING' },
            { $set: { status: 'SUPERSEDED' } },
            { session }
          )
          await closePendingPaymentTickets({
            invoiceId: linkedInvoice._id,
            reasonText: `Hóa đơn ${linkedInvoice.invoiceNumber} đã bị hủy cùng yêu cầu ${ticket.ticketNumber}.`,
            now,
            session,
          })
        }
      }
    }

    await ticket.save({ session })
    if (systemMessages[nextStatus]) {
      await TicketMessage.create(
        [
          {
            ticketId: ticket._id,
            authorType: 'system',
            authorName: 'Hệ thống',
            body: systemMessages[nextStatus],
            isInternalNote: false,
          },
        ],
        { session }
      )
    }
  })

  const actionByStatus = {
    APPROVED: 'TICKET_APPROVE',
    REJECTED: 'TICKET_REJECT',
    DONE: 'TICKET_COMPLETE',
    CANCELLED: 'TICKET_CANCEL',
  }

  await recordAuditLog({
    req,
    action: actionByStatus[nextStatus] || 'TICKET_STATUS_CHANGE',
    targetType: 'Ticket',
    targetId: ticket._id,
    targetName: `${ticket.ticketNumber} - ${ticket.title}`,
    summary: `Chuyển trạng thái ticket ${ticket.ticketNumber}: ${prevStatus} → ${nextStatus}`,
    reason: effectiveReason || undefined,
    details: {
      ticketNumber: ticket.ticketNumber,
      type: ticket.type,
      from: prevStatus,
      to: nextStatus,
    },
  })

  if (['NEEDS_INFO', 'APPROVED', 'REJECTED', 'DONE', 'CANCELLED'].includes(nextStatus)) {
    const label = TICKET_STATUS_LABELS[nextStatus] || nextStatus
    await notifyCustomer(ticket.customerId, {
      type: 'TICKET_STATUS',
      title: `Yêu cầu ${ticket.ticketNumber}: ${label}`,
      body: effectiveReason || ticket.title,
      link: `/tickets/${ticket._id}`,
    })
    if (ticket.createdByType === 'user' && ticket.createdByUserId) {
      await notifyUsers(
        [ticket.createdByUserId],
        {
          type: 'TICKET_STATUS',
          title: `Ticket ${ticket.ticketNumber}: ${label}`,
          body: effectiveReason || ticket.title,
          link: `/tickets/${ticket._id}`,
        },
        { excludeUserId: req.user._id }
      )
    }
  }

  return ticket._id
}
