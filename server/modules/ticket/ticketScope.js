import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Customer from '#models/Customer.js'
import Invoice from '#models/Invoice.js'
import Project from '#models/Project.js'
import { toIdString } from '#utils/ids.js'
import { hasPermission } from '#domain/permissions.js'
import { SERVICE_TICKET_TYPES, safeTrimmedString } from './ticketConstants.js'
import TicketMessage from './TicketMessage.js'

export const buildStaffTicketScopeFilter = async (user) => {
  if (hasPermission(user, 'ticket.view_all')) return {}

  const [customers, projects, invoices] = await Promise.all([
    Customer.find({ supportStaffIds: user._id }).select('_id').lean(),
    Project.find({ leadId: user._id, archivedAt: null }).select('_id').lean(),
    Invoice.find({ leadId: user._id }).select('_id').lean(),
  ])

  const or = []
  if (customers.length > 0) {
    or.push({ customerId: { $in: customers.map((c) => c._id) } })
  }
  if (projects.length > 0) {
    or.push({ projectId: { $in: projects.map((p) => p._id) } })
  }
  if (invoices.length > 0) {
    or.push({
      type: 'INVOICE_PAYMENT',
      'payload.invoiceId': { $in: invoices.map((inv) => String(inv._id)) },
    })
  }
  if (hasPermission(user, 'finance.view_all') && hasPermission(user, 'invoice.view')) {
    or.push({ type: 'INVOICE_PAYMENT' })
  }
  if (hasPermission(user, 'ticket.approve_profile')) {
    or.push({ type: { $in: ['PROFILE_CHANGE', 'PROJECT_CREATE', 'PROJECT_CANCEL'] } })
  }

  return or.length > 0 ? { $or: or } : { _id: { $in: [] } }
}

export const isTicketInStaffScope = async (user, ticket) => {
  if (hasPermission(user, 'ticket.view_all')) return true
  const userId = String(user._id)
  if (ticket.customerId) {
    const customer = Array.isArray(ticket.customerId?.supportStaffIds)
      ? ticket.customerId
      : await Customer.findById(toIdString(ticket.customerId)).select('supportStaffIds').lean()
    if (customer?.supportStaffIds?.some((id) => String(id) === userId)) return true
  }
  if (ticket.projectId) {
    const project =
      ticket.projectId && typeof ticket.projectId === 'object' && 'projectName' in ticket.projectId
        ? ticket.projectId
        : await Project.findOne({ _id: toIdString(ticket.projectId), archivedAt: null })
            .select('leadId')
            .lean()
    if (project?.leadId && String(project.leadId) === userId) return true
  }
  if (ticket.type === 'INVOICE_PAYMENT') {
    if (hasPermission(user, 'finance.view_all') && hasPermission(user, 'invoice.view')) return true
    if (mongoose.isValidObjectId(ticket.payload?.invoiceId)) {
      const invoice = await Invoice.findById(ticket.payload.invoiceId).select('leadId').lean()
      if (invoice?.leadId && String(invoice.leadId) === userId) return true
    }
  }
  if (
    ['PROFILE_CHANGE', 'PROJECT_CREATE', 'PROJECT_CANCEL'].includes(ticket.type) &&
    hasPermission(user, 'ticket.approve_profile')
  ) {
    return true
  }
  return false
}

export const canApproveOrRejectTicket = async (user, ticket) => {
  if (ticket.createdByType === 'user' && String(ticket.createdByUserId) === String(user._id)) {
    return {
      ok: false,
      status: StatusCodes.FORBIDDEN,
      message: 'Người duyệt ticket phải khác người tạo ticket.',
    }
  }

  if (
    ticket.type === 'PROFILE_CHANGE' ||
    ticket.type === 'PROJECT_CREATE' ||
    ticket.type === 'PROJECT_CANCEL'
  ) {
    if (!hasPermission(user, 'ticket.approve_profile')) {
      return {
        ok: false,
        status: StatusCodes.FORBIDDEN,
        message: 'Chỉ quản trị viên (hoặc người có quyền duyệt thông tin / dự án) mới được duyệt loại ticket này.',
      }
    }
    return { ok: true }
  }

  if (ticket.type === 'INVOICE_PAYMENT') {
    if (!hasPermission(user, 'invoice.update_payment')) {
      return {
        ok: false,
        status: StatusCodes.FORBIDDEN,
        message: 'Bạn không có quyền xác nhận thanh toán hóa đơn.',
      }
    }
    if (hasPermission(user, 'finance.view_all')) return { ok: true }
    const invoiceId = safeTrimmedString(ticket.payload?.invoiceId)
    const invoice = mongoose.isValidObjectId(invoiceId)
      ? await Invoice.findById(invoiceId).select('leadId').lean()
      : null
    if (!invoice || !invoice.leadId || String(invoice.leadId) !== String(user._id)) {
      return {
        ok: false,
        status: StatusCodes.FORBIDDEN,
        message: 'Chỉ người phụ trách hóa đơn, bộ phận tài chính toàn hệ thống hoặc quản trị viên mới được duyệt yêu cầu thanh toán này.',
      }
    }
    return { ok: true }
  }

  if (SERVICE_TICKET_TYPES.has(ticket.type)) {
    if (!hasPermission(user, 'ticket.approve_service')) {
      return {
        ok: false,
        status: StatusCodes.FORBIDDEN,
        message: 'Bạn không có quyền duyệt ticket dịch vụ.',
      }
    }
    if (hasPermission(user, 'ticket.view_all')) return { ok: true }
    const projectId = toIdString(ticket.projectId)
    const project = projectId
      ? await Project.findOne({ _id: projectId, archivedAt: null }).select('leadId').lean()
      : null
    if (!project || String(project.leadId) !== String(user._id)) {
      return {
        ok: false,
        status: StatusCodes.FORBIDDEN,
        message: 'Chỉ Kĩ thuật phụ trách dự án hoặc quản trị viên mới được duyệt ticket dịch vụ này.',
      }
    }
    return { ok: true }
  }

  if (!hasPermission(user, 'ticket.manage')) {
    return {
      ok: false,
      status: StatusCodes.FORBIDDEN,
      message: 'Bạn không có quyền xử lý ticket này.',
    }
  }
  return { ok: true }
}

export const populateStaffTicketQuery = (query) =>
  query
    .populate('customerId', 'fullName phone email customerType username supportStaffIds')
    .populate('projectId', 'projectName status leadId')
    .populate('createdByUserId', 'displayName username role')
    .populate('createdByCustomerId', 'fullName')
    .populate('reviewedBy', 'displayName username role')
    .populate('completedBy', 'displayName username role')

export const populatePortalTicketQuery = (query) =>
  query
    .populate('projectId', 'projectName status')
    .populate('createdByUserId', 'displayName')
    .populate('createdByCustomerId', 'fullName')
    .populate('reviewedBy', 'displayName')
    .populate('completedBy', 'displayName')

export const loadTicketMessagesForStaff = (ticketId) =>
  TicketMessage.find({ ticketId })
    .populate('authorUserId', 'displayName role')
    .populate('authorCustomerId', 'fullName')
    .sort({ createdAt: 1, _id: 1 })
    .lean()

export const loadTicketMessagesForPortal = (ticketId) =>
  TicketMessage.find({ ticketId, isInternalNote: { $ne: true } })
    .populate('authorUserId', 'displayName')
    .populate('authorCustomerId', 'fullName')
    .sort({ createdAt: 1, _id: 1 })
    .lean()
