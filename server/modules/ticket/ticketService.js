import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Customer from '#models/Customer.js'
import Invoice from '#models/Invoice.js'
import InvoiceSettlement from '#models/InvoiceSettlement.js'
import Project from '#models/Project.js'
import Service from '#models/Service.js'
import {
  CUSTOMER_PROFILE_FIELDS,
  applyCustomerProfileUpdate,
  findDuplicateCustomerMessage,
} from '#services/customerProfileService.js'
import { loadInvoiceBalances } from '#services/invoiceBalanceService.js'
import { activateDraftProject } from '#services/invoicePaymentService.js'
import { lockInvoice } from '#utils/invoiceLock.js'
import { getAuditChanges, recordAuditLog } from '#utils/auditLogger.js'
import { hasPermission } from '#utils/permissions.js'
import { toIdString } from '#utils/ids.js'
import { MAX_RENEW_DURATION } from '#utils/constants.js'
import { addVat } from '#utils/financials.js'
import { pickRenewalPricing } from '#utils/renewalPricing.js'
import Ticket, { TERMINAL_TICKET_STATUSES, makeTicketNumber } from './Ticket.js'
import TicketMessage from './TicketMessage.js'
import {
  findTicketStaffRecipients,
  notifyCustomer,
  notifyUsers,
} from '#modules/notification/notificationService.js'

export const TICKET_STATUS_LABELS = {
  OPEN: 'Mới tạo',
  IN_REVIEW: 'Đang xem xét',
  NEEDS_INFO: 'Chờ khách bổ sung',
  APPROVED: 'Đã duyệt',
  DONE: 'Hoàn thành',
  REJECTED: 'Từ chối',
  CANCELLED: 'Đã hủy / rút',
}

export const TICKET_STATUS_TRANSITIONS = {
  OPEN: ['IN_REVIEW', 'NEEDS_INFO', 'APPROVED', 'REJECTED', 'CANCELLED'],
  IN_REVIEW: ['NEEDS_INFO', 'APPROVED', 'REJECTED', 'CANCELLED'],
  NEEDS_INFO: ['IN_REVIEW', 'APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['DONE', 'CANCELLED'],
  DONE: [],
  REJECTED: [],
  CANCELLED: [],
}

const SERVICE_TICKET_TYPES = new Set(['SERVICE_ADD', 'SERVICE_RENEW', 'SERVICE_CANCEL'])
const EXECUTION_TICKET_TYPES = new Set([
  'PROJECT_CREATE',
  'SERVICE_ADD',
  'SERVICE_RENEW',
  'SERVICE_CANCEL',
])
const INVOICE_PAYMENT_METHODS = new Set(['BANK_TRANSFER', 'CASH', 'OTHER'])
const ACTIVE_PAYMENT_TICKET_STATUSES = ['OPEN', 'IN_REVIEW', 'NEEDS_INFO', 'APPROVED']
const PROFILE_FIELD_SET = new Set(CUSTOMER_PROFILE_FIELDS)
const FORBIDDEN_PROFILE_KEYS = new Set([
  'supportStaffIds',
  'username',
  'hashedPassword',
  'portalEnabled',
  'mustChangePassword',
  'lastLoginAt',
])

const httpError = (statusCode, message) => {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
}

const MAX_TICKET_ITEMS = 50
const MAX_WEBSITE_DEV_FEE = 100_000_000_000

const safeTrimmedString = (value) => {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'bigint') return String(value).trim()
  return ''
}

const isDomainCatalogService = (service) => {
  const code = safeTrimmedString(service?.code).toUpperCase()
  const name = safeTrimmedString(service?.name).toLowerCase()
  return (
    code === 'DOMAIN' || code.includes('DOMAIN') || name.includes('miền') || name.includes('domain')
  )
}

const extractDomainTld = (packageName) => {
  const trimmed = safeTrimmedString(packageName)
  const dotMatch = trimmed.match(/(\.[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)$/)
  if (dotMatch) return dotMatch[1].toLowerCase()
  const cleaned = trimmed.replace(/^tên\s*miền\s*/i, '').trim()
  if (!cleaned) return '.com'
  return cleaned.startsWith('.') ? cleaned.toLowerCase() : `.${cleaned.toLowerCase()}`
}

const buildPreviewDomainName = (rawBase, packageName) => {
  const base = safeTrimmedString(rawBase).replace(/\s+/g, '') || 'TenMien'
  return `${base}${extractDomainTld(packageName)}`
}

const isValidFullDomain = (value) =>
  /^(?!-)[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$/.test(safeTrimmedString(value))

const isValidDomainBaseName = (value) =>
  /^[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*$/.test(safeTrimmedString(value))

const trimString = (value) => (typeof value === 'string' ? value.trim() : value)

const extractProfileSnapshot = (customer) => ({
  customerType: customer.customerType ?? 'individual',
  fullName: customer.fullName ?? '',
  phone: customer.phone ?? '',
  email: customer.email ?? '',
  address: customer.address ?? '',
  ...(customer.customerType === 'business'
    ? {
        taxCode: customer.taxCode ?? '',
        representativeName: customer.representativeName ?? '',
        representativePhone: customer.representativePhone ?? '',
      }
    : {
        cccd: customer.cccd ?? '',
      }),
})

// Kiểm tra yêu cầu đổi thông tin khách hàng:
// - Không bao giờ cho phép sửa supportStaffIds hoặc thông tin đăng nhập portal
// - Chạy đầy đủ validator của Customer (CCCD 12 số, MST, email đơn...) và kiểm tra trùng CCCD/MST
export const validateProfileChangePayload = async ({
  customer,
  rawChanges,
  session = null,
}) => {
  if (!rawChanges || typeof rawChanges !== 'object' || Array.isArray(rawChanges)) {
    throw httpError(StatusCodes.BAD_REQUEST, 'Vui lòng cung cấp thông tin cần thay đổi.')
  }

  const keys = Object.keys(rawChanges)
  if (keys.length === 0) {
    throw httpError(StatusCodes.BAD_REQUEST, 'Vui lòng chọn ít nhất một thông tin cần thay đổi.')
  }

  for (const key of keys) {
    if (FORBIDDEN_PROFILE_KEYS.has(key)) {
      throw httpError(
        StatusCodes.BAD_REQUEST,
        'Không thể tự thay đổi người phụ trách hoặc thông tin đăng nhập qua yêu cầu này.'
      )
    }
    if (!PROFILE_FIELD_SET.has(key)) {
      throw httpError(StatusCodes.BAD_REQUEST, `Trường thông tin không hợp lệ: ${key}`)
    }
  }

  const candidate = {}
  for (const key of keys) {
    const raw = rawChanges[key]
    if (raw === undefined) continue
    if (raw !== null && typeof raw !== 'string') {
      throw httpError(StatusCodes.BAD_REQUEST, `Giá trị của trường ${key} không hợp lệ.`)
    }
    candidate[key] = raw === null ? '' : trimString(raw)
  }

  const baseSnapshot = extractProfileSnapshot(customer)
  const targetType = candidate.customerType || baseSnapshot.customerType
  const merged = {
    ...baseSnapshot,
    ...candidate,
    customerType: targetType,
  }
  if (targetType === 'individual') {
    delete merged.taxCode
    delete merged.representativeName
    delete merged.representativePhone
  } else {
    delete merged.cccd
  }

  const preview = new Customer({
    _id: customer._id,
    ...merged,
    supportStaffIds: customer.supportStaffIds,
  })

  try {
    await preview.validate()
  } catch (error) {
    const firstMsg = Object.values(error?.errors || {})
      .map((item) => item?.message)
      .find(Boolean)
    throw httpError(StatusCodes.BAD_REQUEST, firstMsg || 'Thông tin khách hàng đề xuất không hợp lệ.')
  }

  const duplicateMessage = await findDuplicateCustomerMessage(preview, session)
  if (duplicateMessage) {
    throw httpError(StatusCodes.CONFLICT, duplicateMessage)
  }

  const nextSnapshot = extractProfileSnapshot(preview)
  const changed = {}
  const previousSnapshot = {}

  for (const field of CUSTOMER_PROFILE_FIELDS) {
    const prevVal = baseSnapshot[field]
    const nextVal = nextSnapshot[field]
    const normalizedPrev = prevVal ?? undefined
    const normalizedNext = nextVal ?? undefined
    if (normalizedPrev !== normalizedNext) {
      if (normalizedNext !== undefined) changed[field] = normalizedNext
      previousSnapshot[field] = prevVal ?? ''
    }
  }

  if (Object.keys(changed).length === 0) {
    throw httpError(StatusCodes.BAD_REQUEST, 'Thông tin đề xuất không có thay đổi so với hiện tại.')
  }

  return {
    changes: changed,
    previousSnapshot,
  }
}

const isValidHttpUrl = (value) => {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export const findInvoiceForTicket = async ({ customerId, rawPayload, session = null }) => {
  const invoiceId = safeTrimmedString(rawPayload?.invoiceId)
  if (!invoiceId || !mongoose.isValidObjectId(invoiceId)) {
    throw httpError(StatusCodes.BAD_REQUEST, 'Mã hóa đơn không hợp lệ.')
  }
  const query = Invoice.findOne({ _id: invoiceId, customerId })
  if (session) query.session(session)
  const invoice = await query.lean()
  if (!invoice) {
    throw httpError(StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn.')
  }
  return invoice
}

// Kiểm tra yêu cầu xác nhận thanh toán hóa đơn (dùng các trường đối soát tạm thời khi chưa có upload ảnh)
export const validateInvoicePaymentPayload = async ({
  invoice,
  rawPayload,
  excludeTicketId = null,
  session = null,
  requireNoDuplicate = true,
}) => {
  if (!invoice) {
    throw httpError(StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn.')
  }
  if (invoice.paymentStatus === 'VOID') {
    throw httpError(StatusCodes.CONFLICT, 'Hóa đơn đã bị hủy, không thể gửi yêu cầu thanh toán.')
  }

  let paymentKind = 'INVOICE'
  let expectedAmount = Math.round(Number(invoice.total ?? 0))

  if (invoice.paymentStatus === 'PAID') {
    const balance = (await loadInvoiceBalances([invoice], session)).get(String(invoice._id)) ?? 0
    if (balance <= 0) {
      throw httpError(StatusCodes.CONFLICT, 'Hóa đơn này đã được thanh toán đầy đủ.')
    }
    paymentKind = 'BALANCE'
    expectedAmount = Math.round(balance)
  }

  if (requireNoDuplicate) {
    const dupFilter = {
      type: 'INVOICE_PAYMENT',
      'payload.invoiceId': String(invoice._id),
      status: { $in: ACTIVE_PAYMENT_TICKET_STATUSES },
      ...(excludeTicketId ? { _id: { $ne: excludeTicketId } } : {}),
    }
    const existing = await Ticket.exists(dupFilter).session(session)
    if (existing) {
      throw httpError(
        StatusCodes.CONFLICT,
        'Hóa đơn này đã có yêu cầu thanh toán đang chờ xử lý.'
      )
    }
  }

  const input =
    rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload) ? rawPayload : {}

  const paymentMethod = safeTrimmedString(input.paymentMethod) || 'BANK_TRANSFER'
  if (!INVOICE_PAYMENT_METHODS.has(paymentMethod)) {
    throw httpError(StatusCodes.BAD_REQUEST, 'Hình thức thanh toán không hợp lệ.')
  }

  const rawAmount =
    input.amount === undefined || input.amount === null || input.amount === ''
      ? expectedAmount
      : Number(input.amount)
  if (
    !Number.isFinite(rawAmount) ||
    rawAmount <= 0 ||
    rawAmount > MAX_WEBSITE_DEV_FEE ||
    !Number.isInteger(Math.round(rawAmount))
  ) {
    throw httpError(StatusCodes.BAD_REQUEST, 'Số tiền thanh toán không hợp lệ.')
  }
  const amount = Math.round(rawAmount)

  const paidAtRaw = safeTrimmedString(input.paidAt)
  const paidAtDate = paidAtRaw ? new Date(paidAtRaw) : new Date()
  if (
    Number.isNaN(paidAtDate.getTime()) ||
    paidAtDate.getUTCFullYear() < 2000 ||
    paidAtDate.getTime() > Date.now() + 24 * 60 * 60 * 1000
  ) {
    throw httpError(StatusCodes.BAD_REQUEST, 'Thời gian thanh toán không hợp lệ.')
  }

  const bankName = safeTrimmedString(input.bankName).slice(0, 120)
  const senderName = safeTrimmedString(input.senderName).slice(0, 120)
  const senderAccountLast4 = safeTrimmedString(input.senderAccountLast4).slice(0, 30)
  const transactionRef = safeTrimmedString(input.transactionRef).slice(0, 100)
  const transferNote = safeTrimmedString(input.transferNote).slice(0, 300)
  const proofUrl = safeTrimmedString(input.proofUrl).slice(0, 500)

  if (proofUrl && !isValidHttpUrl(proofUrl)) {
    throw httpError(
      StatusCodes.BAD_REQUEST,
      'Link biên lai chỉ chấp nhận địa chỉ http:// hoặc https:// hợp lệ.'
    )
  }

  if (
    paymentMethod === 'BANK_TRANSFER' &&
    !transactionRef &&
    !transferNote &&
    !senderName &&
    !proofUrl
  ) {
    throw httpError(
      StatusCodes.BAD_REQUEST,
      'Vui lòng nhập ít nhất một thông tin đối soát (mã giao dịch, nội dung chuyển khoản, tên người chuyển hoặc link biên lai).'
    )
  }

  return {
    invoiceId: String(invoice._id),
    invoiceNumber: invoice.invoiceNumber,
    projectName: invoice.projectName,
    sourceType: invoice.sourceType,
    paymentKind,
    expectedAmount,
    amount,
    paymentMethod,
    paidAt: paidAtDate.toISOString(),
    bankName,
    senderName,
    senderAccountLast4,
    transactionRef,
    transferNote,
    proofUrl,
  }
}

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
  if (ticket.type === 'INVOICE_PAYMENT' && mongoose.isValidObjectId(ticket.payload?.invoiceId)) {
    const invoice = await Invoice.findById(ticket.payload.invoiceId).select('leadId').lean()
    if (invoice?.leadId && String(invoice.leadId) === userId) return true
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

  if (ticket.type === 'PROFILE_CHANGE' || ticket.type === 'PROJECT_CREATE') {
    if (!hasPermission(user, 'ticket.approve_profile')) {
      return {
        ok: false,
        status: StatusCodes.FORBIDDEN,
        message: 'Chỉ quản trị viên (hoặc người có quyền duyệt thông tin) mới được duyệt loại ticket này.',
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
    if (hasPermission(user, 'project.view_all')) return { ok: true }
    const invoiceId = safeTrimmedString(ticket.payload?.invoiceId)
    const invoice = mongoose.isValidObjectId(invoiceId)
      ? await Invoice.findById(invoiceId).select('leadId').lean()
      : null
    if (!invoice || !invoice.leadId || String(invoice.leadId) !== String(user._id)) {
      return {
        ok: false,
        status: StatusCodes.FORBIDDEN,
        message: 'Chỉ Kĩ thuật phụ trách hóa đơn hoặc quản trị viên mới được duyệt yêu cầu thanh toán này.',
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

const buildEstimatedCatalogItems = async (rawItems = []) => {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { items: [], estimatedTotal: 0, meta: [] }
  }
  if (rawItems.length > MAX_TICKET_ITEMS) {
    throw httpError(StatusCodes.BAD_REQUEST, `Tối đa ${MAX_TICKET_ITEMS} gói dịch vụ trong một yêu cầu.`)
  }

  const normalized = []
  const meta = []
  let estimatedTotal = 0

  const packageIds = rawItems
    .map((entry) => safeTrimmedString(entry?.packageId))
    .filter((id) => mongoose.isValidObjectId(id))

  const services =
    packageIds.length > 0
      ? await Service.find({ 'packages._id': { $in: packageIds } })
          .select('name code packages')
          .lean()
      : []

  const packageMap = new Map()
  for (const svc of services) {
    for (const pkg of svc.packages || []) {
      packageMap.set(String(pkg._id), { service: svc, pkg })
    }
  }

  for (const raw of rawItems) {
    const packageId = safeTrimmedString(raw?.packageId)
    const match = packageMap.get(packageId)
    if (!match) {
      throw httpError(StatusCodes.BAD_REQUEST, 'Gói dịch vụ đề xuất không tồn tại trong danh mục.')
    }
    const duration = Number(raw?.duration ?? 1)
    if (!Number.isInteger(duration) || duration < 1 || duration > MAX_RENEW_DURATION) {
      throw httpError(
        StatusCodes.BAD_REQUEST,
        `Thời lượng phải là số nguyên từ 1 đến ${MAX_RENEW_DURATION}.`
      )
    }
    const { pkg, service } = match
    const customName = typeof raw?.packageName === 'string' ? raw.packageName.trim().slice(0, 200) : ''
    const vatRate = Number(pkg.vatRate ?? 0)
    const unitSelling = Number(pkg.sellingPrice ?? 0)
    const lineTotal = Math.round(addVat(unitSelling * duration, vatRate))
    estimatedTotal += lineTotal
    normalized.push({
      serviceName: service.name,
      packageId: pkg._id,
      packageName: customName || pkg.packageName,
      duration,
      durationUnit: pkg.unitPeriod,
      estimatedSellingPrice: unitSelling,
      estimatedVatRate: vatRate,
      estimatedTotal: lineTotal,
    })
    meta.push({
      isDomain: isDomainCatalogService(service),
      rawPackageName: pkg.packageName,
    })
  }

  return { items: normalized, estimatedTotal, meta }
}

export const validateServiceTicketPayload = async ({ type, project = null, rawPayload = null }) => {
  const input = rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload) ? rawPayload : {}

  if (type === 'PROJECT_CREATE') {
    const rawHasExistingDomain = input.hasExistingDomain
    if (rawHasExistingDomain !== undefined && typeof rawHasExistingDomain !== 'boolean') {
      throw httpError(StatusCodes.BAD_REQUEST, 'Trạng thái tên miền hiện có không hợp lệ.')
    }

    let projectName =
      typeof input.projectName === 'string' ? input.projectName.trim().slice(0, 300) : ''
    const domainBaseName =
      typeof input.domainBaseName === 'string' ? input.domainBaseName.trim().slice(0, 200) : ''
    const websiteDevFee =
      input.websiteDevFee !== undefined && input.websiteDevFee !== null && input.websiteDevFee !== ''
        ? Number(input.websiteDevFee)
        : 0
    if (!Number.isFinite(websiteDevFee) || websiteDevFee < 0 || websiteDevFee > MAX_WEBSITE_DEV_FEE) {
      throw httpError(StatusCodes.BAD_REQUEST, 'Phí làm web dự kiến không hợp lệ.')
    }
    const { items, estimatedTotal, meta } = await buildEstimatedCatalogItems(input.items || [])
    const domainIndexes = meta.flatMap((entry, idx) => (entry.isDomain ? [idx] : []))

    if (rawHasExistingDomain === true) {
      if (!isValidFullDomain(projectName)) {
        throw httpError(
          StatusCodes.BAD_REQUEST,
          'Vui lòng nhập tên miền đầy đủ hợp lệ (VD: example.com, shop-abc.vn).'
        )
      }
      if (domainIndexes.length > 0) {
        throw httpError(
          StatusCodes.BAD_REQUEST,
          'Đã chọn có sẵn tên miền, vui lòng không chọn thêm gói tên miền.'
        )
      }
    } else if (rawHasExistingDomain === false) {
      if (!isValidDomainBaseName(domainBaseName)) {
        throw httpError(
          StatusCodes.BAD_REQUEST,
          'Tên website chỉ được gồm chữ không dấu, số và dấu gạch ngang ở giữa; không có khoảng trắng hay ký tự đặc biệt.'
        )
      }
      if (domainIndexes.length > 1) {
        throw httpError(StatusCodes.BAD_REQUEST, 'Chỉ được chọn một gói tên miền cho dự án mới.')
      }
      if (domainIndexes.length === 0) {
        const catalogServices = await Service.find({ 'packages.0': { $exists: true } })
          .select('name code')
          .lean()
        if (catalogServices.some(isDomainCatalogService)) {
          throw httpError(StatusCodes.BAD_REQUEST, 'Vui lòng chọn một gói tên miền để tiếp tục.')
        }
        projectName = projectName || domainBaseName
      } else {
        const domainIdx = domainIndexes[0]
        const fullDomain = buildPreviewDomainName(domainBaseName, meta[domainIdx].rawPackageName)
        if (!isValidFullDomain(fullDomain)) {
          throw httpError(
            StatusCodes.BAD_REQUEST,
            'Tên miền ghép từ tên website và gói tên miền chưa hợp lệ.'
          )
        }
        projectName = fullDomain
        items[domainIdx] = { ...items[domainIdx], packageName: fullDomain }
      }
    }

    return {
      ...(typeof rawHasExistingDomain === 'boolean'
        ? { hasExistingDomain: rawHasExistingDomain }
        : {}),
      ...(rawHasExistingDomain === false && domainBaseName ? { domainBaseName } : {}),
      ...(projectName ? { projectName } : {}),
      websiteDevFee: Math.round(websiteDevFee),
      items,
      estimatedTotal: Math.round(websiteDevFee) + estimatedTotal,
      priceDisclaimer: 'Giá tạm tính theo bảng giá hiện tại; giá chính thức lấy từ danh mục lúc thực hiện.',
    }
  }

  if (type === 'SERVICE_ADD') {
    if (!project) {
      throw httpError(StatusCodes.BAD_REQUEST, 'Ticket thêm gói dịch vụ bắt buộc phải gắn dự án.')
    }
    if (project.status === 'CANCELLED') {
      throw httpError(StatusCodes.BAD_REQUEST, 'Dự án đã hủy, không thể yêu cầu thêm gói dịch vụ.')
    }
    const { items, estimatedTotal } = await buildEstimatedCatalogItems(input.items || [])
    if (items.length === 0) {
      throw httpError(StatusCodes.BAD_REQUEST, 'Vui lòng chọn ít nhất một gói dịch vụ cần thêm.')
    }
    return {
      items,
      estimatedTotal,
      priceDisclaimer: 'Giá tạm tính theo bảng giá hiện tại; giá chính thức lấy từ danh mục lúc thực hiện.',
    }
  }

  if (type === 'SERVICE_RENEW') {
    if (!project) {
      throw httpError(StatusCodes.BAD_REQUEST, 'Ticket gia hạn dịch vụ bắt buộc phải gắn dự án.')
    }
    if (project.status === 'CANCELLED') {
      throw httpError(StatusCodes.BAD_REQUEST, 'Dự án đã hủy, không thể yêu cầu gia hạn dịch vụ.')
    }
    const rawItems = Array.isArray(input.items) ? input.items : []
    if (rawItems.length === 0) {
      throw httpError(StatusCodes.BAD_REQUEST, 'Vui lòng chọn ít nhất một gói dịch vụ cần gia hạn.')
    }
    if (rawItems.length > MAX_TICKET_ITEMS) {
      throw httpError(StatusCodes.BAD_REQUEST, `Tối đa ${MAX_TICKET_ITEMS} gói dịch vụ trong một yêu cầu.`)
    }

    const serviceIds = [
      ...new Set(
        (project.serviceItems || [])
          .map((item) => toIdString(item.serviceId))
          .filter((id) => mongoose.isValidObjectId(id))
      ),
    ]
    const services =
      serviceIds.length > 0
        ? await Service.find({ _id: { $in: serviceIds } })
            .select('packages')
            .lean()
        : []
    const packagesByService = new Map(services.map((svc) => [String(svc._id), svc.packages || []]))

    const items = []
    let estimatedTotal = 0
    const seen = new Set()
    for (const raw of rawItems) {
      const itemId = safeTrimmedString(raw?.itemId)
      if (!itemId || seen.has(itemId)) {
        throw httpError(StatusCodes.BAD_REQUEST, 'Danh sách gói yêu cầu gia hạn không hợp lệ.')
      }
      seen.add(itemId)
      const projectItem = (project.serviceItems || []).find((entry) => String(entry._id) === itemId)
      if (!projectItem) {
        throw httpError(StatusCodes.BAD_REQUEST, 'Không tìm thấy gói dịch vụ trong dự án.')
      }
      if (projectItem.status === 'CANCELLED') {
        throw httpError(
          StatusCodes.BAD_REQUEST,
          `Gói "${projectItem.packageName}" đã bị hủy, không thể yêu cầu gia hạn.`
        )
      }
      const duration = Number(raw?.duration ?? 1)
      if (!Number.isInteger(duration) || duration < 1 || duration > MAX_RENEW_DURATION) {
        throw httpError(
          StatusCodes.BAD_REQUEST,
          `Thời lượng gia hạn phải là số nguyên từ 1 đến ${MAX_RENEW_DURATION}.`
        )
      }
      const pricing = pickRenewalPricing(
        projectItem,
        packagesByService.get(toIdString(projectItem.serviceId))
      )
      const lineTotal = Math.round(
        addVat(Number(pricing.sellingPrice || 0) * duration, Number(pricing.vatRate || 0))
      )
      estimatedTotal += lineTotal
      items.push({
        itemId: projectItem._id,
        packageName: projectItem.packageName,
        duration,
        durationUnit: projectItem.durationUnit,
        estimatedSellingPrice: Number(pricing.sellingPrice || 0),
        estimatedVatRate: Number(pricing.vatRate || 0),
        estimatedTotal: lineTotal,
      })
    }
    return {
      items,
      estimatedTotal,
      priceDisclaimer: 'Giá tạm tính theo bảng giá hiện tại; giá chính thức lấy từ danh mục lúc thực hiện.',
    }
  }

  if (type === 'SERVICE_CANCEL') {
    if (!project) {
      throw httpError(StatusCodes.BAD_REQUEST, 'Ticket hủy / bỏ hủy gói bắt buộc phải gắn dự án.')
    }
    const action = input.action === 'UNDO_CANCEL' ? 'UNDO_CANCEL' : 'CANCEL'
    const rawItems = Array.isArray(input.items) ? input.items : []
    if (rawItems.length > MAX_TICKET_ITEMS) {
      throw httpError(StatusCodes.BAD_REQUEST, `Tối đa ${MAX_TICKET_ITEMS} gói dịch vụ trong một yêu cầu.`)
    }
    const items = []
    const seen = new Set()
    for (const raw of rawItems) {
      const itemId = safeTrimmedString(raw?.itemId)
      if (!itemId || seen.has(itemId)) continue
      seen.add(itemId)
      const projectItem = (project.serviceItems || []).find((entry) => String(entry._id) === itemId)
      if (!projectItem) {
        throw httpError(StatusCodes.BAD_REQUEST, 'Không tìm thấy gói dịch vụ trong dự án.')
      }
      if (action === 'CANCEL' && projectItem.status === 'CANCELLED') {
        throw httpError(
          StatusCodes.BAD_REQUEST,
          `Gói "${projectItem.packageName}" đã được hủy trước đó.`
        )
      }
      if (
        action === 'UNDO_CANCEL' &&
        (!projectItem.cancelAtEnd || !['ACTIVE', 'EXPIRING_SOON'].includes(projectItem.status))
      ) {
        throw httpError(
          StatusCodes.BAD_REQUEST,
          `Gói "${projectItem.packageName}" hiện không có yêu cầu hủy để bỏ.`
        )
      }
      items.push({
        itemId: projectItem._id,
        packageName: projectItem.packageName,
      })
    }
    if (items.length === 0) {
      throw httpError(StatusCodes.BAD_REQUEST, 'Vui lòng chọn ít nhất một gói dịch vụ.')
    }
    return { action, items }
  }

  return null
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
    const targetInvoice = invoice || (await findInvoiceForTicket({ customerId: customer._id, rawPayload }))
    payload = await validateInvoicePaymentPayload({ invoice: targetInvoice, rawPayload })
  } else if (
    type === 'PROJECT_CREATE' ||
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

  await ticket.save()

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
    ticket.type === 'PROFILE_CHANGE' || ticket.type === 'PROJECT_CREATE'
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

  if (nextStatus === 'APPROVED' || nextStatus === 'REJECTED') {
    const authCheck = await canApproveOrRejectTicket(req.user, ticket)
    if (!authCheck.ok) {
      throw httpError(authCheck.status, authCheck.message)
    }
  } else if (!hasPermission(req.user, 'ticket.manage')) {
    throw httpError(StatusCodes.FORBIDDEN, 'Bạn không có quyền xử lý ticket này.')
  }

  if (nextStatus === 'DONE' && (EXECUTION_TICKET_TYPES.has(ticket.type) || ticket.type === 'INVOICE_PAYMENT')) {
    throw httpError(
      StatusCodes.BAD_REQUEST,
      ticket.type === 'INVOICE_PAYMENT'
        ? 'Ticket thanh toán hóa đơn sẽ tự động hoàn thành khi được duyệt xác nhận thanh toán.'
        : 'Ticket dự án / dịch vụ chỉ tự động hoàn thành khi thực thi thao tác tương ứng.'
    )
  }

  if (nextStatus === 'CANCELLED' && ticket.usedAt) {
    throw httpError(StatusCodes.CONFLICT, 'Ticket đã được sử dụng để thực thi thao tác, không thể hủy.')
  }

  const now = new Date()

  // Duyệt ticket thanh toán hóa đơn: khóa hóa đơn, xác nhận PAID (hoặc thu chênh lệch) + kích hoạt dự án trong cùng transaction
  if (nextStatus === 'APPROVED' && ticket.type === 'INVOICE_PAYMENT') {
    await mongoose.connection.transaction(async (session) => {
      const freshTicket = await Ticket.findOne({
        _id: ticket._id,
        __v: ticket.__v,
        usedAt: null,
        status: { $in: ['OPEN', 'IN_REVIEW', 'NEEDS_INFO'] },
      }).session(session)

      if (!freshTicket) {
        throw httpError(
          StatusCodes.CONFLICT,
          'Ticket vừa được người khác xử lý, vui lòng tải lại trang.'
        )
      }

      const invoiceId = safeTrimmedString(freshTicket.payload?.invoiceId)
      if (!mongoose.isValidObjectId(invoiceId)) {
        throw httpError(StatusCodes.BAD_REQUEST, 'Ticket thiếu mã hóa đơn hợp lệ.')
      }

      const invoice = await lockInvoice(invoiceId, session, { customerId: freshTicket.customerId })
      if (!invoice) {
        throw httpError(StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn của ticket.')
      }
      if (invoice.paymentStatus === 'VOID') {
        throw httpError(StatusCodes.CONFLICT, 'Hóa đơn đã bị hủy, không thể xác nhận thanh toán.')
      }

      const paymentKind = freshTicket.payload?.paymentKind === 'BALANCE' ? 'BALANCE' : 'INVOICE'

      if (paymentKind === 'BALANCE') {
        if (invoice.paymentStatus !== 'PAID') {
          throw httpError(
            StatusCodes.CONFLICT,
            'Trạng thái hóa đơn đã thay đổi, vui lòng đối chiếu lại trước khi duyệt.'
          )
        }
        const balance = (await loadInvoiceBalances([invoice], session)).get(String(invoice._id)) ?? 0
        if (balance <= 0) {
          throw httpError(StatusCodes.CONFLICT, 'Hóa đơn không còn khoản chênh lệch phải thu.')
        }
        const expected = Number(freshTicket.payload?.expectedAmount)
        if (Number.isFinite(expected) && expected !== balance) {
          throw httpError(
            StatusCodes.CONFLICT,
            'Số dư hóa đơn đã thay đổi, vui lòng đối chiếu lại trước khi duyệt.'
          )
        }
        await InvoiceSettlement.create(
          [
            {
              invoiceId: invoice._id,
              invoiceNumber: invoice.invoiceNumber,
              customerId: invoice.customerId,
              createdBy: req.user._id,
              amount: balance,
              note: trimmedNote || `Thu chênh lệch qua ticket ${freshTicket.ticketNumber}`,
            },
          ],
          { session }
        )
        await recordAuditLog({
          req,
          session,
          action: 'INVOICE_SETTLEMENT',
          targetType: 'Invoice',
          targetId: invoice._id,
          targetName: invoice.invoiceNumber,
          summary: `Thu thêm hóa đơn ${invoice.invoiceNumber} qua ticket ${freshTicket.ticketNumber}`,
          reason: trimmedNote || null,
          details: { amount: balance, ticketId: freshTicket._id, ticketNumber: freshTicket.ticketNumber },
        })
      } else {
        const previousStatus = invoice.paymentStatus
        if (previousStatus === 'PAID') {
          throw httpError(
            StatusCodes.CONFLICT,
            'Hóa đơn đã được xác nhận thanh toán trước đó. Vui lòng đóng hoặc hủy ticket này.'
          )
        }
        invoice.paymentStatus = 'PAID'
        invoice.paidAt = now
        await invoice.save({ session })
        if (invoice.sourceType === 'SALE') {
          await activateDraftProject(invoice, req.user, session)
        }
        await recordAuditLog({
          req,
          session,
          action: 'INVOICE_PAYMENT_STATUS_UPDATE',
          targetType: 'Invoice',
          targetId: invoice._id,
          targetName: invoice.invoiceNumber,
          summary: `Cập nhật thanh toán hóa đơn ${invoice.invoiceNumber} qua ticket ${freshTicket.ticketNumber}`,
          reason: trimmedNote || null,
          details: {
            before: previousStatus,
            after: 'PAID',
            ticketId: freshTicket._id,
            ticketNumber: freshTicket.ticketNumber,
          },
        })
      }

      freshTicket.status = 'DONE'
      freshTicket.reviewedBy = req.user._id
      freshTicket.reviewedAt = now
      freshTicket.reviewNote = trimmedNote || effectiveReason
      freshTicket.completedBy = req.user._id
      freshTicket.completedAt = now
      freshTicket.usedAt = now
      freshTicket.usedForType = 'Invoice'
      freshTicket.usedForId = invoice._id
      freshTicket.lastActivityAt = now
      await freshTicket.save({ session })

      await TicketMessage.create(
        [
          {
            ticketId: freshTicket._id,
            authorType: 'system',
            authorName: 'Hệ thống',
            body:
              paymentKind === 'BALANCE'
                ? trimmedNote
                  ? `Đã xác nhận thu chênh lệch cho hóa đơn ${invoice.invoiceNumber}. Ghi chú: ${trimmedNote}`
                  : `Đã xác nhận thu chênh lệch cho hóa đơn ${invoice.invoiceNumber}.`
                : trimmedNote
                  ? `Đã xác nhận thanh toán hóa đơn ${invoice.invoiceNumber}. Ghi chú: ${trimmedNote}`
                  : `Đã xác nhận thanh toán hóa đơn ${invoice.invoiceNumber}.`,
            isInternalNote: false,
          },
        ],
        { session }
      )

      await recordAuditLog({
        session,
        req,
        action: 'TICKET_APPROVE',
        targetType: 'Ticket',
        targetId: freshTicket._id,
        targetName: `${freshTicket.ticketNumber} - ${freshTicket.title}`,
        summary: `Duyệt & xác nhận thanh toán ticket ${freshTicket.ticketNumber}`,
        details: {
          ticketNumber: freshTicket.ticketNumber,
          type: freshTicket.type,
          invoiceNumber: invoice.invoiceNumber,
          paymentKind,
          status: 'DONE',
        },
      })
    })

    await notifyCustomer(ticket.customerId, {
      type: 'TICKET_STATUS',
      title: `Yêu cầu ${ticket.ticketNumber} đã được xác nhận thanh toán`,
      body: trimmedNote || ticket.title,
      link: `/tickets/${ticket._id}`,
    })
    if (ticket.createdByType === 'user' && ticket.createdByUserId) {
      await notifyUsers(
        [ticket.createdByUserId],
        {
          type: 'TICKET_STATUS',
          title: `Ticket ${ticket.ticketNumber} đã được xác nhận thanh toán`,
          body: trimmedNote || ticket.title,
          link: `/tickets/${ticket._id}`,
        },
        { excludeUserId: req.user._id }
      )
    }

    return ticket._id
  }

  // Duyệt ticket đổi thông tin khách hàng: cập nhật Customer + đồng bộ hóa đơn chưa thu trong cùng transaction
  if (nextStatus === 'APPROVED' && ticket.type === 'PROFILE_CHANGE') {
    await mongoose.connection.transaction(async (session) => {
      const freshTicket = await Ticket.findOne({
        _id: ticket._id,
        __v: ticket.__v,
        usedAt: null,
        status: { $in: ['OPEN', 'IN_REVIEW', 'NEEDS_INFO'] },
      }).session(session)

      if (!freshTicket) {
        throw httpError(
          StatusCodes.CONFLICT,
          'Ticket vừa được người khác xử lý, vui lòng tải lại trang.'
        )
      }

      const customer = await Customer.findById(freshTicket.customerId).session(session)
      if (!customer) {
        throw httpError(StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng của ticket.')
      }

      const validated = await validateProfileChangePayload({
        customer,
        rawChanges: freshTicket.payload?.changes,
        session,
      })

      const { syncedUnpaidInvoices } = await applyCustomerProfileUpdate({
        customer,
        payload: validated.changes,
        session,
      })

      freshTicket.payload = validated
      freshTicket.status = 'DONE'
      freshTicket.reviewedBy = req.user._id
      freshTicket.reviewedAt = now
      freshTicket.reviewNote = trimmedNote || effectiveReason
      freshTicket.completedBy = req.user._id
      freshTicket.completedAt = now
      freshTicket.usedAt = now
      freshTicket.usedForType = 'Customer'
      freshTicket.usedForId = customer._id
      freshTicket.lastActivityAt = now

      await freshTicket.save({ session })

      await TicketMessage.create(
        [
          {
            ticketId: freshTicket._id,
            authorType: 'system',
            authorName: 'Hệ thống',
            body:
              trimmedNote
                ? `Yêu cầu cập nhật thông tin đã được duyệt và áp dụng. Ghi chú: ${trimmedNote}`
                : 'Yêu cầu cập nhật thông tin đã được duyệt và áp dụng.',
            isInternalNote: false,
          },
        ],
        { session }
      )

      const changedFields = Object.hasOwn(validated.changes, 'customerType')
        ? CUSTOMER_PROFILE_FIELDS
        : Object.keys(validated.changes)

      await recordAuditLog({
        session,
        req,
        action: 'CUSTOMER_UPDATE',
        targetType: 'Customer',
        targetId: customer._id,
        targetName: customer.fullName,
        summary: `Cập nhật khách hàng qua ticket ${freshTicket.ticketNumber}`,
        details: {
          ticketId: freshTicket._id,
          ticketNumber: freshTicket.ticketNumber,
          syncedUnpaidInvoices,
          changes: getAuditChanges(validated.previousSnapshot, customer, changedFields),
        },
      })

      await recordAuditLog({
        session,
        req,
        action: 'TICKET_APPROVE',
        targetType: 'Ticket',
        targetId: freshTicket._id,
        targetName: `${freshTicket.ticketNumber} - ${freshTicket.title}`,
        summary: `Duyệt & áp dụng ticket đổi thông tin ${freshTicket.ticketNumber}`,
        details: {
          ticketNumber: freshTicket.ticketNumber,
          type: freshTicket.type,
          status: 'DONE',
          syncedUnpaidInvoices,
        },
      })
    })

    await notifyCustomer(ticket.customerId, {
      type: 'TICKET_STATUS',
      title: `Yêu cầu ${ticket.ticketNumber} đã được duyệt & áp dụng`,
      body: trimmedNote || ticket.title,
      link: `/tickets/${ticket._id}`,
    })
    if (ticket.createdByType === 'user' && ticket.createdByUserId) {
      await notifyUsers(
        [ticket.createdByUserId],
        {
          type: 'TICKET_STATUS',
          title: `Ticket ${ticket.ticketNumber} đã được duyệt & áp dụng`,
          body: trimmedNote || ticket.title,
          link: `/tickets/${ticket._id}`,
        },
        { excludeUserId: req.user._id }
      )
    }

    return ticket._id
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
