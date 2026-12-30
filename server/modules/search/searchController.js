import { StatusCodes } from 'http-status-codes'
import Customer from '#models/Customer.js'
import Invoice from '#models/Invoice.js'
import Project from '#models/Project.js'
import Service from '#models/Service.js'
import User from '#models/User.js'
import Vendor from '#models/Vendor.js'
import Workspace from '#models/Workspace.js'
import Ticket from '#modules/ticket/Ticket.js'
import { buildStaffTicketScopeFilter } from '#modules/ticket/ticketService.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { getCustomerScope } from '#domain/customerAccess.js'
import { buildSearchRegex, readSearchQuery } from '#utils/pagination.js'
import { hasPermission } from '#domain/permissions.js'
import { fail, ok } from '#utils/response.js'
import { getWorkspaceScope } from '#domain/workspaceAccess.js'

const GROUP_LIMIT = 5
const MIN_QUERY_LENGTH = 2

const emptyGroups = () => ({
  customers: [],
  projects: [],
  invoices: [],
  tickets: [],
  workspaces: [],
  packages: [],
  vendors: [],
  staff: [],
})

const mergeScope = (scopeFilter, searchCondition) =>
  scopeFilter && Object.keys(scopeFilter).length > 0
    ? { $and: [scopeFilter, searchCondition] }
    : searchCondition

export const globalSearch = asyncHandler(async (req, res) => {
  const search = readSearchQuery(req.query.q)
  if (search.error) return fail(res, StatusCodes.BAD_REQUEST, search.error)

  const q = search.value.trim()
  if (q.length < MIN_QUERY_LENGTH) {
    return ok(res, emptyGroups())
  }

  const regex = buildSearchRegex(q)
  const user = req.user
  const tasks = {}

  if (hasPermission(user, 'customer.view')) {
    const scope = getCustomerScope(user)
    tasks.customers = Customer.find(
      mergeScope(scope, {
        $or: [
          { fullName: regex },
          { phone: regex },
          { email: regex },
          { taxCode: regex },
          { cccd: regex },
          { username: regex },
        ],
      })
    )
      .select('fullName phone customerType username')
      .sort({ updatedAt: -1, _id: -1 })
      .limit(GROUP_LIMIT)
      .lean()
  }

  if (hasPermission(user, 'project.view')) {
    const scope = hasPermission(user, 'project.view_all')
      ? { archivedAt: null }
      : { leadId: user._id, archivedAt: null }
    tasks.projects = Project.find(
      mergeScope(scope, {
        $or: [{ projectName: regex }, { 'serviceItems.packageName': regex }],
      })
    )
      .select('projectName status customerId')
      .populate('customerId', 'fullName')
      .sort({ updatedAt: -1, _id: -1 })
      .limit(GROUP_LIMIT)
      .lean()
  }

  if (hasPermission(user, 'invoice.view')) {
    const scope = hasPermission(user, 'project.view_all') ? {} : { leadId: user._id }
    tasks.invoices = Invoice.find(
      mergeScope(scope, {
        $or: [{ invoiceNumber: regex }, { customerName: regex }, { projectName: regex }],
      })
    )
      .select('invoiceNumber customerName projectName total paymentStatus')
      .sort({ issuedAt: -1, _id: -1 })
      .limit(GROUP_LIMIT)
      .lean()
  }

  if (hasPermission(user, 'ticket.view')) {
    const scope = await buildStaffTicketScopeFilter(user)
    tasks.tickets = Ticket.find(
      mergeScope(scope, {
        $or: [{ ticketNumber: regex }, { title: regex }],
      })
    )
      .select('ticketNumber title type status')
      .sort({ lastActivityAt: -1, _id: -1 })
      .limit(GROUP_LIMIT)
      .lean()
  }

  {
    const { filter: wsScope } = await getWorkspaceScope(user)
    tasks.workspaces = Workspace.find(
      mergeScope(
        { ...wsScope, archivedAt: null },
        { $or: [{ name: regex }, { description: regex }] }
      )
    )
      .select('name description')
      .sort({ updatedAt: -1, _id: -1 })
      .limit(GROUP_LIMIT)
      .lean()
  }

  if (hasPermission(user, 'service.view')) {
    tasks.services = Service.find({
      $or: [{ name: regex }, { code: regex }, { 'packages.packageName': regex }],
    })
      .select('name code packages._id packages.packageName packages.sellingPrice')
      .sort({ name: 1 })
      .limit(10)
      .lean()
  }

  if (hasPermission(user, 'vendor.view')) {
    tasks.vendors = Vendor.find({
      $or: [{ name: regex }, { taxCode: regex }, { address: regex }],
    })
      .select('name taxCode')
      .sort({ name: 1 })
      .limit(GROUP_LIMIT)
      .lean()
  }

  if (hasPermission(user, 'staff.manage')) {
    tasks.staff = User.find({
      $or: [{ displayName: regex }, { username: regex }, { email: regex }],
    })
      .select('displayName username role isActive')
      .sort({ displayName: 1 })
      .limit(GROUP_LIMIT)
      .lean()
  }

  const keys = Object.keys(tasks)
  const resolved = await Promise.all(keys.map((key) => tasks[key]))
  const map = Object.fromEntries(keys.map((key, idx) => [key, resolved[idx]]))

  const packages = []
  for (const svc of map.services || []) {
    const svcMatches = regex.test(svc.name || '') || regex.test(svc.code || '')
    for (const pkg of svc.packages || []) {
      if (svcMatches || regex.test(pkg.packageName || '')) {
        packages.push({
          _id: pkg._id,
          serviceId: svc._id,
          serviceName: svc.name,
          packageName: pkg.packageName,
          sellingPrice: Number(pkg.sellingPrice ?? 0),
          link: `/services/${svc._id}/packages/${pkg._id}`,
        })
        if (packages.length >= GROUP_LIMIT) break
      }
    }
    if (packages.length >= GROUP_LIMIT) break
  }

  return ok(res, {
    customers: (map.customers || []).map((c) => ({
      _id: c._id,
      fullName: c.fullName,
      phone: c.phone || '',
      customerType: c.customerType,
      username: c.username || '',
      link: `/customers/${c._id}`,
    })),
    projects: (map.projects || []).map((p) => ({
      _id: p._id,
      projectName: p.projectName,
      status: p.status,
      customerName: p.customerId?.fullName || '',
      link: `/projects/${p._id}`,
    })),
    invoices: (map.invoices || []).map((inv) => ({
      _id: inv._id,
      invoiceNumber: inv.invoiceNumber,
      customerName: inv.customerName || '',
      projectName: inv.projectName || '',
      total: Number(inv.total ?? 0),
      paymentStatus: inv.paymentStatus,
      link: `/invoices?q=${encodeURIComponent(inv.invoiceNumber)}`,
    })),
    tickets: (map.tickets || []).map((t) => ({
      _id: t._id,
      ticketNumber: t.ticketNumber,
      title: t.title,
      type: t.type,
      status: t.status,
      link: `/tickets/${t._id}`,
    })),
    workspaces: (map.workspaces || []).map((ws) => ({
      _id: ws._id,
      name: ws.name,
      description: ws.description || '',
      link: `/workspace/${ws._id}`,
    })),
    packages,
    vendors: (map.vendors || []).map((v) => ({
      _id: v._id,
      name: v.name,
      taxCode: v.taxCode || '',
      link: `/vendors/${v._id}`,
    })),
    staff: (map.staff || []).map((u) => ({
      _id: u._id,
      displayName: u.displayName || u.username,
      username: u.username,
      role: u.role,
      isActive: Boolean(u.isActive),
      link: `/staff/${u._id}`,
    })),
  })
})
