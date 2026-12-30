import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Invoice from '#models/Invoice.js'
import InvoiceAdjustment from '#models/InvoiceAdjustment.js'
import InvoiceSettlement from '#models/InvoiceSettlement.js'
import Ticket from '#modules/ticket/Ticket.js'
import { getPaymentAvailability } from '#modules/payment/paymentConfig.js'
import { createOrReusePaymentIntent } from '#modules/payment/paymentService.js'
import { loadInvoiceBalances } from '#services/invoiceBalanceService.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import {
  buildPaginationMeta,
  buildSearchRegex,
  getAsString,
  parsePagination,
  readSearchQuery,
} from '#utils/pagination.js'
import { fail, ok, okPaged } from '#utils/response.js'
import {
  toPortalInvoiceAdjustmentDto,
  toPortalInvoiceDto,
  toPortalInvoiceSettlementDto,
} from './portalDto.js'

const ACTIVE_TICKET_STATUSES = ['OPEN', 'IN_REVIEW', 'NEEDS_INFO', 'APPROVED']

const loadPendingPaymentTicketMap = async (customerId, invoiceIds) => {
  const map = new Map()
  if (!Array.isArray(invoiceIds) || invoiceIds.length === 0) return map
  const tickets = await Ticket.find({
    customerId,
    type: 'INVOICE_PAYMENT',
    'payload.invoiceId': { $in: invoiceIds.map((id) => String(id)) },
    status: { $in: ACTIVE_TICKET_STATUSES },
  })
    .select('_id ticketNumber status payload.invoiceId')
    .sort({ createdAt: -1 })
    .lean()

  for (const ticket of tickets) {
    const key = String(ticket.payload?.invoiceId || '')
    if (key && !map.has(key)) map.set(key, ticket)
  }
  return map
}

export const getPortalInvoicePaymentConfig = asyncHandler(async (req, res) => {
  const availability = await getPaymentAvailability()
  return ok(res, availability)
})

export const createPortalInvoicePaymentIntent = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
  }

  const invoice = await Invoice.findOne({
    _id: req.params.id,
    customerId: req.customer._id,
  }).lean()
  if (!invoice) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
  }

  const result = await createOrReusePaymentIntent({
    customerId: req.customer._id,
    invoice,
  })
  return ok(res, result)
})

export const getPortalInvoicesSummary = asyncHandler(async (req, res) => {
  const invoices = await Invoice.find({ customerId: req.customer._id })
    .select('_id paymentStatus total')
    .lean()
  const balances = await loadInvoiceBalances(invoices)

  let unpaidCount = 0
  let paidCount = 0
  let voidCount = 0
  let unpaidAmount = 0

  for (const invoice of invoices) {
    if (invoice.paymentStatus === 'DRAFT' || invoice.paymentStatus === 'UNPAID') {
      unpaidCount += 1
      unpaidAmount += Number(invoice.total || 0)
    } else if (invoice.paymentStatus === 'PAID') {
      paidCount += 1
      const balance = Number(balances.get(String(invoice._id)) ?? 0)
      if (balance > 0) {
        unpaidAmount += balance
      }
    } else if (invoice.paymentStatus === 'VOID') {
      voidCount += 1
    }
  }

  return ok(res, {
    totalInvoices: invoices.length,
    unpaidCount,
    paidCount,
    voidCount,
    unpaidAmount,
  })
})

export const getPortalInvoices = asyncHandler(async (req, res) => {
  const { all: _ignoredAll, ...safeQuery } = req.query
  const paging = parsePagination(safeQuery, { defaultPageSize: 20 })
  if (paging.error) return fail(res, StatusCodes.BAD_REQUEST, paging.error)

  const search = readSearchQuery(req.query.q)
  if (search.error) return fail(res, StatusCodes.BAD_REQUEST, search.error)

  const filter = { customerId: req.customer._id }

  const paymentStatus = getAsString(req.query.paymentStatus)
  if (paymentStatus && paymentStatus !== 'all') {
    if (!['DRAFT', 'UNPAID', 'PAID', 'VOID'].includes(paymentStatus)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái thanh toán không hợp lệ')
    }
    filter.paymentStatus =
      paymentStatus === 'UNPAID' ? { $in: ['DRAFT', 'UNPAID'] } : paymentStatus
  }

  const regex = buildSearchRegex(search.value)
  if (regex) {
    filter.$or = [{ invoiceNumber: regex }, { projectName: regex }]
  }

  const listQuery = Invoice.find(filter).sort({ issuedAt: -1, createdAt: -1, _id: -1 })
  if (!paging.all) listQuery.skip(paging.skip).limit(paging.pageSize)

  const [invoices, total] = await Promise.all([listQuery.lean(), Invoice.countDocuments(filter)])
  const [balances, pendingTickets] = await Promise.all([
    loadInvoiceBalances(invoices),
    loadPendingPaymentTicketMap(
      req.customer._id,
      invoices.map((inv) => inv._id)
    ),
  ])

  const items = invoices.map((invoice) => {
    const key = String(invoice._id)
    return toPortalInvoiceDto(invoice, {
      balance: balances.get(key) ?? 0,
      pendingPaymentTicket: pendingTickets.get(key) ?? null,
    })
  })

  return okPaged(res, items, buildPaginationMeta(paging, total))
})

export const getPortalInvoiceById = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
  }

  const invoice = await Invoice.findOne({
    _id: req.params.id,
    customerId: req.customer._id,
  }).lean()
  if (!invoice) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn')
  }

  const [adjustments, settlements, balances, pendingTickets] = await Promise.all([
    InvoiceAdjustment.find({ invoiceId: invoice._id }).sort({ issuedAt: 1, _id: 1 }).lean(),
    InvoiceSettlement.find({ invoiceId: invoice._id }).sort({ createdAt: 1, _id: 1 }).lean(),
    loadInvoiceBalances([invoice]),
    loadPendingPaymentTicketMap(req.customer._id, [invoice._id]),
  ])

  const key = String(invoice._id)
  return ok(res, {
    ...toPortalInvoiceDto(invoice, {
      balance: balances.get(key) ?? 0,
      pendingPaymentTicket: pendingTickets.get(key) ?? null,
    }),
    adjustments: adjustments.map(toPortalInvoiceAdjustmentDto),
    settlements: settlements.map(toPortalInvoiceSettlementDto),
  })
})
