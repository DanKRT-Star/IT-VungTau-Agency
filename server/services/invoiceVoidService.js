// Hủy / khôi phục hóa đơn CHƯA THU khi dự án bị hủy / mở lại.
// Sổ cái bất biến nên doanh thu được giảm (hoặc ghi lại) bằng sự kiện ADJUSTMENT mới, ghi vào tháng hiện tại.
import { StatusCodes } from 'http-status-codes'
import Invoice from '#models/Invoice.js'
import PaymentIntent from '#modules/payment/PaymentIntent.js'
import Ticket from '#modules/ticket/Ticket.js'
import TicketMessage from '#modules/ticket/TicketMessage.js'
import { closePendingPaymentTickets } from '#modules/ticket/ticketPaymentClosure.js'
import { lockInvoice } from '#domain/invoiceLock.js'
import { getActiveProjectEvents, recordLedgerEvents } from '#domain/ledger.js'

export const UNCOLLECTED_STATUSES = ['DRAFT', 'UNPAID']

const MONEY_FIELDS = ['grossRevenue', 'revenue', 'cost', 'discountGross', 'discountExVat', 'discountVat']

// Cộng dồn các dòng theo PM và lineId rồi đảo dấu: mỗi PM một sự kiện, bỏ các dòng đã triệt tiêu
export const buildReversalEvents = (events, { invoiceId, occurredAt }) => {
  const byLead = new Map()
  for (const event of events) {
    const leadKey = String(event.leadId ?? '')
    if (!byLead.has(leadKey)) byLead.set(leadKey, { event, lines: new Map() })
    const { lines } = byLead.get(leadKey)
    for (const line of event.lines || []) {
      const total = lines.get(line.lineId)
      const next = { ...line }
      for (const field of MONEY_FIELDS) {
        next[field] = Number(total?.[field] || 0) - Number(line[field] || 0)
      }
      lines.set(line.lineId, next)
    }
  }

  return [...byLead.values()].flatMap(({ event, lines }) => {
    const changed = [...lines.values()].filter((line) => MONEY_FIELDS.some((f) => Math.abs(line[f]) > 1e-6))
    if (changed.length === 0) return []
    return [
      {
        eventType: 'ADJUSTMENT',
        occurredAt,
        customerId: event.customerId ?? null,
        leadId: event.leadId ?? null,
        voidsInvoiceId: invoiceId,
        lines: changed,
      },
    ]
  })
}

// recordLedgerEvents gán một PM chung cho cả lô nên ghi từng sự kiện với PM của chính nó
const record = async (events, project, customerName, session) => {
  for (const event of events) {
    await recordLedgerEvents(
      [event],
      { projectId: project._id, projectName: project.projectName, leadId: event.leadId, customerName },
      session
    )
  }
}

// Trả về số hóa đơn đã hủy
export const voidUncollectedInvoices = async ({ project, customerName, now, session }) => {
  const found = await Invoice.find({ projectId: project._id, paymentStatus: { $in: UNCOLLECTED_STATUSES } })
    .sort({ _id: 1 })
    .select('_id')
    .session(session)
    .lean()
  if (found.length === 0) return []

  const events = await getActiveProjectEvents(project._id, session)
  const numbers = []
  for (const { _id } of found) {
    const invoice = await lockInvoice(_id, session, { projectId: project._id })
    if (!invoice) {
      const error = new Error('Hóa đơn vừa bị thay đổi hoặc xóa, vui lòng thử lại')
      error.status = StatusCodes.CONFLICT
      throw error
    }
    const sales = events.filter((event) => String(event.invoiceId) === String(_id))
    const isDeferredPending = Boolean(invoice.pendingAction && !invoice.appliedAt)
    const isUnrecordedDraft = invoice.paymentStatus === 'DRAFT' && invoice.sourceType === 'SALE'
    if (sales.length === 0 && invoice.total > 0 && !isDeferredPending && !isUnrecordedDraft) {
      const error = new Error(
        `Hóa đơn ${invoice.invoiceNumber} không có bút toán doanh thu tương ứng, cần đối soát trước khi hủy dự án`
      )
      error.status = StatusCodes.CONFLICT
      throw error
    }
    if (isDeferredPending) {
      invoice.statusBeforeVoid = null
      invoice.voidedPermanently = true
    } else {
      invoice.statusBeforeVoid = invoice.paymentStatus
    }
    invoice.paymentStatus = 'VOID'
    invoice.voidedAt = now
    await invoice.save({ session })
    await PaymentIntent.updateMany(
      { invoiceId: invoice._id, status: 'PENDING' },
      { $set: { status: 'SUPERSEDED' } },
      { session }
    )
    await closePendingPaymentTickets({
      invoiceId: invoice._id,
      reasonText: `Hóa đơn ${invoice.invoiceNumber} đã được hủy do dự án "${project.projectName}" bị hủy.`,
      now,
      session,
    })
    if (isDeferredPending && invoice.sourceTicketId) {
      const sourceTicket = await Ticket.findOne({
        _id: invoice.sourceTicketId,
        usedAt: null,
        status: { $in: ['OPEN', 'IN_REVIEW', 'NEEDS_INFO', 'APPROVED'] },
      }).session(session)
      if (sourceTicket) {
        sourceTicket.status = 'CANCELLED'
        sourceTicket.closedReason = `Dự án "${project.projectName}" đã bị hủy nên hóa đơn ${invoice.invoiceNumber} đã bị hủy.`
        sourceTicket.lastActivityAt = now
        await sourceTicket.save({ session })
        await TicketMessage.create(
          [
            {
              ticketId: sourceTicket._id,
              authorType: 'system',
              authorName: 'Hệ thống',
              body: `Yêu cầu và hóa đơn ${invoice.invoiceNumber} đã được hủy tự động do dự án "${project.projectName}" bị hủy.`,
              isInternalNote: false,
            },
          ],
          { session }
        )
      }
    }
    await record(buildReversalEvents(sales, { invoiceId: _id, occurredAt: now }), project, customerName, session)
    numbers.push(invoice.invoiceNumber)
  }
  return numbers
}

// Mở lại dự án: trả hóa đơn về trạng thái trước khi hủy và ghi lại doanh thu đã giảm
export const restoreVoidedInvoices = async ({ project, customerName, now, session }) => {
  const found = await Invoice.find({ projectId: project._id, paymentStatus: 'VOID' })
    .sort({ _id: 1 })
    .select('_id')
    .session(session)
    .lean()
  if (found.length === 0) return []

  const events = await getActiveProjectEvents(project._id, session)
  const numbers = []
  for (const { _id } of found) {
    const invoice = await lockInvoice(_id, session, { projectId: project._id })
    if (!invoice) {
      const error = new Error('Hóa đơn vừa bị thay đổi hoặc xóa, vui lòng thử lại')
      error.status = StatusCodes.CONFLICT
      throw error
    }
    // Bỏ qua hóa đơn đã hủy vĩnh viễn (ticket đã hủy hoặc hóa đơn bổ sung rỗng đã xóa hết gói)
    if (invoice.voidedPermanently) {
      continue
    }
    if (!invoice.statusBeforeVoid && invoice.total === 0 && (!invoice.items || invoice.items.length === 0)) {
      continue
    }
    const reversals = events.filter((event) => String(event.voidsInvoiceId) === String(_id))
    invoice.paymentStatus = invoice.statusBeforeVoid || 'UNPAID'
    invoice.statusBeforeVoid = null
    invoice.voidedAt = null
    await invoice.save({ session })
    await record(buildReversalEvents(reversals, { invoiceId: _id, occurredAt: now }), project, customerName, session)
    numbers.push(invoice.invoiceNumber)
  }
  return numbers
}
