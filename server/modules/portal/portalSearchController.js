import { StatusCodes } from 'http-status-codes'
import Invoice from '#models/Invoice.js'
import Project from '#models/Project.js'
import Ticket from '#modules/ticket/Ticket.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { buildSearchRegex, readSearchQuery } from '#utils/pagination.js'
import { fail, ok } from '#utils/response.js'

const GROUP_LIMIT = 5
const MIN_QUERY_LENGTH = 2

export const portalGlobalSearch = asyncHandler(async (req, res) => {
  const search = readSearchQuery(req.query.q)
  if (search.error) return fail(res, StatusCodes.BAD_REQUEST, search.error)

  const q = search.value.trim()
  if (q.length < MIN_QUERY_LENGTH) {
    return ok(res, { projects: [], invoices: [], tickets: [] })
  }

  const regex = buildSearchRegex(q)
  const customerId = req.customer._id

  const [projects, invoices, tickets] = await Promise.all([
    Project.find({
      customerId,
      archivedAt: null,
      $or: [{ projectName: regex }, { 'serviceItems.packageName': regex }],
    })
      .select('projectName status')
      .sort({ updatedAt: -1, _id: -1 })
      .limit(GROUP_LIMIT)
      .lean(),
    Invoice.find({
      customerId,
      $or: [{ invoiceNumber: regex }, { projectName: regex }],
    })
      .select('invoiceNumber projectName total paymentStatus')
      .sort({ issuedAt: -1, _id: -1 })
      .limit(GROUP_LIMIT)
      .lean(),
    Ticket.find({
      customerId,
      $or: [{ ticketNumber: regex }, { title: regex }],
    })
      .select('ticketNumber title type status')
      .sort({ lastActivityAt: -1, _id: -1 })
      .limit(GROUP_LIMIT)
      .lean(),
  ])

  return ok(res, {
    projects: projects.map((p) => ({
      _id: p._id,
      projectName: p.projectName,
      status: p.status,
      link: `/services?q=${encodeURIComponent(p.projectName)}`,
    })),
    invoices: invoices.map((inv) => ({
      _id: inv._id,
      invoiceNumber: inv.invoiceNumber,
      projectName: inv.projectName || '',
      total: Number(inv.total ?? 0),
      paymentStatus: inv.paymentStatus,
      link: `/invoices?q=${encodeURIComponent(inv.invoiceNumber)}`,
    })),
    tickets: tickets.map((t) => ({
      _id: t._id,
      ticketNumber: t.ticketNumber,
      title: t.title,
      type: t.type,
      status: t.status,
      link: `/tickets/${t._id}`,
    })),
  })
})
