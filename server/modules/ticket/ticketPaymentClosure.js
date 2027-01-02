import Ticket from './Ticket.js'
import TicketMessage from './TicketMessage.js'
import { ACTIVE_PAYMENT_TICKET_STATUSES } from './ticketConstants.js'

// Đóng toàn bộ ticket INVOICE_PAYMENT đang hoạt động của cùng hóa đơn sau khi thanh toán/thu chênh lệch hoàn tất.
export const closePendingPaymentTickets = async ({
  invoiceId,
  reasonText,
  now = new Date(),
  session,
  excludeTicketId = null,
}) => {
  const filter = {
    type: 'INVOICE_PAYMENT',
    'payload.invoiceId': String(invoiceId),
    status: { $in: ACTIVE_PAYMENT_TICKET_STATUSES },
    ...(excludeTicketId ? { _id: { $ne: excludeTicketId } } : {}),
  }

  const pending = await Ticket.find(filter).session(session)
  for (const ticket of pending) {
    ticket.status = 'DONE'
    ticket.completedAt = now
    ticket.usedAt = now
    ticket.usedForType = 'Invoice'
    ticket.usedForId = invoiceId
    ticket.reviewNote = reasonText
    ticket.lastActivityAt = now
    await ticket.save({ session })

    await TicketMessage.create(
      [
        {
          ticketId: ticket._id,
          authorType: 'system',
          authorName: 'Hệ thống',
          body: reasonText,
          isInternalNote: false,
        },
      ],
      { session, ordered: true }
    )
  }

  return pending.length
}
