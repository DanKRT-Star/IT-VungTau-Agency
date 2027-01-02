import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Invoice from '#models/Invoice.js'
import InvoiceAdjustment from '#models/InvoiceAdjustment.js'
import InvoiceSettlement from '#models/InvoiceSettlement.js'
import PaymentIntent from '#modules/payment/PaymentIntent.js'
import Ticket from '#modules/ticket/Ticket.js'
import logger from '#utils/logger.js'
import { ACTIVE_PAYMENT_TICKET_STATUSES } from '#modules/ticket/ticketConstants.js'
import { closePendingPaymentTickets } from '#modules/ticket/ticketPaymentClosure.js'
import { activateDraftProject, applyPendingTicketAction } from '#services/invoicePaymentService.js'
import { notifyCustomer, notifyUsers } from '#modules/notification/notificationService.js'
import { loadInvoiceBalances } from '#services/invoiceBalanceService.js'
import {
  reconcileLedgerOnSettlement,
  reverseLedgerOnSettlementReversal,
} from '#services/settlementLedgerService.js'
import { resolveSafeEffectiveDate } from '#domain/paymentDate.js'
import { findReversibleSettlement } from '#domain/invoiceBalance.js'
import { fail, ok, okPaged } from '#utils/response.js'
import { lockInvoice } from '#domain/invoiceLock.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import {
  buildPaginationMeta,
  buildSearchRegex,
  getAsString,
  parsePagination,
  readSearchQuery,
} from '#utils/pagination.js'
import { hasPermission } from '#domain/permissions.js'
import { isAdminUser } from '#domain/financeRules.js'

// Người có finance.view_all thấy mọi hóa đơn; người khác chỉ thấy hóa đơn do mình phụ trách lúc xuất (leadId snapshot trên hóa đơn,
// không phụ thuộc dự án còn tồn tại hay không)
const getInvoiceScope = async (user) => (hasPermission(user, 'finance.view_all') ? {} : { leadId: user._id })

const getInvoices = asyncHandler(async (req, res) => {
  const paging = parsePagination(req.query, { defaultPageSize: 20 })
  if (paging.error) return fail(res, StatusCodes.BAD_REQUEST, paging.error)

  const search = readSearchQuery(req.query.q)
  if (search.error) return fail(res, StatusCodes.BAD_REQUEST, search.error)

  const scope = await getInvoiceScope(req.user)
  const filter = { ...scope }

  const paymentStatus = getAsString(req.query.paymentStatus)
  if (paymentStatus && paymentStatus !== 'all') {
    if (!['DRAFT', 'UNPAID', 'PAID', 'VOID'].includes(paymentStatus)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái thanh toán không hợp lệ')
    }
    // Gộp cả hóa đơn DRAFT (chờ kích hoạt dự án) khi lọc UNPAID để UI chỉ hiển thị "Chưa thanh toán"
    filter.paymentStatus =
      paymentStatus === 'UNPAID' ? { $in: ['DRAFT', 'UNPAID'] } : paymentStatus
  }

  const regex = buildSearchRegex(search.value)
  if (regex) {
    filter.$or = [{ invoiceNumber: regex }, { customerName: regex }, { projectName: regex }]
  }

  const listQuery = Invoice.find(filter).sort({ issuedAt: -1, createdAt: -1, _id: -1 })
  if (!paging.all) listQuery.skip(paging.skip).limit(paging.pageSize)

  const [invoices, total] = await Promise.all([
    listQuery.lean(),
    Invoice.countDocuments(filter),
  ])

  const balances = await loadInvoiceBalances(invoices)
  const items = invoices.map((invoice) => ({
    ...invoice,
    balance: balances.get(String(invoice._id)) ?? 0,
  }))
  return okPaged(res, items, buildPaginationMeta(paging, total))
})

const getInvoiceById = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
  }
  const scope = await getInvoiceScope(req.user)
  const invoice = await Invoice.findOne({ _id: req.params.id, ...scope })
  if (!invoice) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
  // Phiếu điều chỉnh (nếu dự án bị sửa sau khi hóa đơn đã thanh toán)
  const adjustments = await InvoiceAdjustment.find({ invoiceId: invoice._id })
    .sort({ issuedAt: 1, _id: 1 })
    .lean()
  const settlements = await InvoiceSettlement.find({ invoiceId: invoice._id })
    .sort({ createdAt: 1, _id: 1 })
    .populate('createdBy', 'displayName')
    .lean()
  const balances = await loadInvoiceBalances([invoice])
  return ok(res, {
    ...invoice.toObject(),
    adjustments,
    settlements,
    balance: balances.get(String(invoice._id)) ?? 0,
  })
})

class SettlementError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

// Khóa hóa đơn trong transaction rồi mới đọc số dư: hai người bấm cùng lúc thì người sau chạy lại
// trên số dư mới (MongoDB write conflict) nên không thu / hoàn hai lần.
const withLockedInvoice = async (req, res, work) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
  }
  const scope = await getInvoiceScope(req.user)
  const found = await Invoice.findOne({ _id: req.params.id, ...scope }).select('_id').lean()
  if (!found) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')

  try {
    let result
    await mongoose.connection.transaction(async (session) => {
      const locked = await lockInvoice(found._id, session, scope)
      if (!locked) throw new SettlementError(StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
      const invoice = locked.toObject()
      result = await work(invoice, session)
    })
    return ok(res, result)
  } catch (error) {
    if (error instanceof SettlementError) return fail(res, error.status, error.message)
    throw error
  }
}

const saveSettlement = async (req, session, invoice, data, action, summary) => {
  const [settlement] = await InvoiceSettlement.create(
    [
      {
        invoiceId: invoice._id,
        invoiceNumber: invoice.invoiceNumber,
        customerId: invoice.customerId,
        createdBy: req.user?._id ?? null,
        ...data,
      },
    ],
    { session }
  )
  await recordAuditLog({
    req,
    session,
    action,
    targetType: 'Invoice',
    targetId: invoice._id,
    targetName: invoice.invoiceNumber,
    summary,
    reason: data.note || null,
    details: { amount: data.amount },
  })
  return settlement.toObject()
}

const readNote = (value) => (typeof value === 'string' ? value.trim().slice(0, 500) : '')

// Kiểm soát chéo: nhân sự không phải Admin đã tạo ticket INVOICE_PAYMENT đang chờ
// cho hóa đơn này thì không được tự xác nhận thanh toán trực tiếp để lách duyệt.
const assertNoSelfPaymentTicket = async ({ invoiceId, user, session }) => {
  if (!user?._id || isAdminUser(user)) return
  const selfTicket = await Ticket.findOne({
    type: 'INVOICE_PAYMENT',
    'payload.invoiceId': String(invoiceId),
    status: { $in: ACTIVE_PAYMENT_TICKET_STATUSES },
    createdByType: 'user',
    createdByUserId: user._id,
  })
    .select('ticketNumber')
    .session(session)
    .lean()
  if (selfTicket) {
    throw new SettlementError(
      StatusCodes.FORBIDDEN,
      `Bạn là người tạo ticket thanh toán ${selfTicket.ticketNumber} cho hóa đơn này nên không thể tự xác nhận thanh toán trực tiếp.`
    )
  }
}

// POST /invoices/:id/settlements   body: { expectedAmount, note? }
// Ghi nhận đã thu thêm (số dư dương) hoặc đã hoàn tiền (số dư âm, chỉ admin) đúng bằng số dư hiện tại
const createSettlement = asyncHandler(async (req, res) => {
  const expected = Number(req.body?.expectedAmount)
  return withLockedInvoice(req, res, async (invoice, session) => {
    const balance = (await loadInvoiceBalances([invoice], session)).get(String(invoice._id)) ?? 0
    if (!balance) {
      throw new SettlementError(StatusCodes.CONFLICT, 'Hóa đơn không còn khoản phải thu hay phải hoàn')
    }
    if (expected !== balance) {
      throw new SettlementError(StatusCodes.CONFLICT, 'Số dư vừa thay đổi, vui lòng tải lại')
    }
    if (balance < 0 && !isAdminUser(req.user)) {
      throw new SettlementError(StatusCodes.FORBIDDEN, 'Chỉ quản trị viên được xác nhận đã hoàn tiền')
    }
    if (balance > 0) {
      await assertNoSelfPaymentTicket({ invoiceId: invoice._id, user: req.user, session })
    }
    const now = new Date()
    const latestAdj =
      balance > 0
        ? await InvoiceAdjustment.findOne({ invoiceId: invoice._id })
            .sort({ issuedAt: -1, _id: -1 })
            .select('issuedAt')
            .session(session)
            .lean()
        : null
    const { effectiveAt } = req.body?.paidAt
      ? resolveSafeEffectiveDate({
          txDate: req.body.paidAt,
          invoice,
          minDate: latestAdj?.issuedAt ?? invoice.issuedAt,
          allowPastMonth: isAdminUser(req.user),
          now,
        })
      : { effectiveAt: now }
    const created = await saveSettlement(
      req,
      session,
      invoice,
      { amount: balance, note: readNote(req.body?.note), occurredAt: effectiveAt },
      'INVOICE_SETTLEMENT',
      `${balance > 0 ? 'Thu thêm' : 'Hoàn tiền'} hóa đơn ${invoice.invoiceNumber}`
    )
    await reconcileLedgerOnSettlement({
      invoice,
      settlement: created,
      effectiveAt,
      session,
    })
    if (balance > 0) {
      await PaymentIntent.updateMany(
        { invoiceId: invoice._id, paymentKind: 'BALANCE', status: 'PENDING' },
        { $set: { status: 'SUPERSEDED' } },
        { session }
      )
      await closePendingPaymentTickets({
        invoiceId: invoice._id,
        reasonText: `Khoản chênh lệch hóa đơn ${invoice.invoiceNumber} đã được xác nhận thu thủ công.`,
        now: new Date(),
        session,
      })
    }
    return created
  })
})

// POST /invoices/:id/settlements/reverse   body: { reason }   (admin, khi ghi nhầm)
const reverseSettlement = asyncHandler(async (req, res) => {
  if (!isAdminUser(req.user)) {
    return fail(res, StatusCodes.FORBIDDEN, 'Chỉ quản trị viên được hủy lần thu / hoàn tiền')
  }
  const reason = readNote(req.body?.reason)
  if (!reason) return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng nhập lý do')
  return withLockedInvoice(req, res, async (invoice, session) => {
    const settlements = await InvoiceSettlement.find({ invoiceId: invoice._id }).session(session).lean()
    const target = findReversibleSettlement(settlements)
    if (!target) {
      throw new SettlementError(StatusCodes.CONFLICT, 'Không có lần thu / hoàn nào để hủy')
    }
    const now = new Date()
    const created = await saveSettlement(
      req,
      session,
      invoice,
      { amount: -target.amount, note: reason, reversalOf: target._id, occurredAt: now },
      'INVOICE_SETTLEMENT_REVERSE',
      `Hủy lần thu / hoàn tiền của hóa đơn ${invoice.invoiceNumber}`
    )
    await reverseLedgerOnSettlementReversal({
      invoice,
      reversalSettlement: created,
      reversedSettlementId: target._id,
      effectiveAt: now,
      session,
    })
    return created
  })
})

const updatePaymentStatus = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
  }
  const { paymentStatus } = req.body || {}
  if (paymentStatus !== 'PAID') {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      'Chỉ hỗ trợ xác nhận đã thanh toán hóa đơn; không cho phép chuyển về chưa thanh toán.'
    )
  }

  const scope = await getInvoiceScope(req.user)
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : ''
  let invoice
  let pendingResult = null
  try {
    await mongoose.connection.transaction(async (session) => {
      invoice = await lockInvoice(req.params.id, session, scope)
      if (!invoice) throw new SettlementError(StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
      const previousStatus = invoice.paymentStatus
      if (previousStatus === paymentStatus) return
      if (previousStatus === 'VOID') {
        throw new SettlementError(StatusCodes.CONFLICT, 'Hóa đơn đã hủy, hãy mở lại dự án nếu cần thu tiền')
      }
      await assertNoSelfPaymentTicket({ invoiceId: invoice._id, user: req.user, session })
      const now = new Date()
      const { effectiveAt, paidAt } = req.body?.paidAt
        ? resolveSafeEffectiveDate({
            txDate: req.body.paidAt,
            invoice,
            allowPastMonth: isAdminUser(req.user),
            now,
          })
        : { effectiveAt: now, paidAt: now }
      invoice.paymentStatus = 'PAID'
      invoice.paidAt = paidAt
      await invoice.save({ session })
      await PaymentIntent.updateMany(
        { invoiceId: invoice._id, status: 'PENDING' },
        { $set: { status: 'SUPERSEDED' } },
        { session }
      )
      pendingResult = await applyPendingTicketAction({
        invoice,
        actor: req.user,
        req,
        session,
        now,
        effectiveAt,
        sourceLabel: 'được xác nhận thanh toán thủ công',
      })
      if (invoice.sourceType === 'SALE') {
        await activateDraftProject(invoice, req.user, session, effectiveAt)
      }
      await closePendingPaymentTickets({
        invoiceId: invoice._id,
        reasonText: `Hóa đơn ${invoice.invoiceNumber} đã được xác nhận thanh toán thủ công.`,
        now,
        session,
      })
      await recordAuditLog({ req, session, action: 'INVOICE_PAYMENT_STATUS_UPDATE',
        targetType: 'Invoice', targetId: invoice._id, targetName: invoice.invoiceNumber,
        summary: `Cập nhật thanh toán hóa đơn ${invoice.invoiceNumber}`, reason: reason || null,
        details: { before: previousStatus, after: 'PAID' } })
    })
  } catch (error) {
    if (error instanceof SettlementError) return fail(res, error.status, error.message)
    throw error
  }

  if (pendingResult?.completedTicketInfo) {
    const info = pendingResult.completedTicketInfo
    try {
      await notifyCustomer(info.customerId, {
        type: 'TICKET_STATUS',
        title: `Yêu cầu ${info.ticketNumber} đã hoàn thành tự động`,
        body: info.summaryText,
        link: `/tickets/${info.ticketId}`,
      })
      if (info.createdByType === 'user' && info.createdByUserId) {
        await notifyUsers(
          [info.createdByUserId],
          {
            type: 'TICKET_STATUS',
            title: `Ticket ${info.ticketNumber} đã hoàn thành tự động`,
            body: info.summaryText,
            link: `/tickets/${info.ticketId}`,
          },
          { excludeUserId: req.user._id }
        )
      }
    } catch (notifyErr) {
      logger.error('Không gửi được thông báo hoàn thành ticket sau khi thu tiền:', notifyErr)
    }
  }

  return ok(res, invoice)
})

export { getInvoices, getInvoiceById, updatePaymentStatus, createSettlement, reverseSettlement }
