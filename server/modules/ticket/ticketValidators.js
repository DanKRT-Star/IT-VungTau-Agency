import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Customer from '#models/Customer.js'
import Invoice from '#models/Invoice.js'
import Service from '#models/Service.js'
import {
  CUSTOMER_PROFILE_FIELDS,
  findDuplicateCustomerMessage,
} from '#services/customerProfileService.js'
import { loadInvoiceBalances } from '#services/invoiceBalanceService.js'
import { getProjectCancelByTicketError } from '#services/projectService.js'
import { MAX_RENEW_DURATION } from '#utils/constants.js'
import { addVat } from '#domain/financials.js'
import { toIdString } from '#utils/ids.js'
import { pickRenewalPricing } from '#domain/renewalPricing.js'
import {
  ACTIVE_PAYMENT_TICKET_STATUSES,
  FORBIDDEN_PROFILE_KEYS,
  INVOICE_PAYMENT_METHODS,
  MAX_TICKET_ITEMS,
  MAX_WEBSITE_DEV_FEE,
  PROFILE_FIELD_SET,
  httpError,
  safeTrimmedString,
} from './ticketConstants.js'
import Ticket from './Ticket.js'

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
    !Number.isInteger(rawAmount)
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

export const findPendingRenewalConflict = async ({
  project,
  itemIds = [],
  excludeTicketId = null,
  session = null,
}) => {
  const wantedIds = new Set(itemIds.map((id) => String(id)).filter(Boolean))
  if (!project?._id || wantedIds.size === 0) return null

  const nameOf = (itemId) => {
    const matched = (project.serviceItems || []).find((entry) => String(entry._id) === String(itemId))
    return matched?.packageName || ''
  }

  const invQuery = Invoice.find({
    projectId: project._id,
    paymentStatus: { $in: ['DRAFT', 'UNPAID'] },
    appliedAt: null,
    'pendingAction.type': 'SERVICE_RENEW',
  })
    .select('invoiceNumber pendingAction.items')
    .lean()
  if (session) invQuery.session(session)

  const ticketFilter = {
    type: 'SERVICE_RENEW',
    projectId: project._id,
    status: { $in: ACTIVE_PAYMENT_TICKET_STATUSES },
    ...(excludeTicketId ? { _id: { $ne: excludeTicketId } } : {}),
  }
  const ticketQuery = Ticket.find(ticketFilter).select('ticketNumber payload.items').lean()
  if (session) ticketQuery.session(session)

  const [pendingInvoices, activeTickets] = session
    ? [await invQuery, await ticketQuery]
    : await Promise.all([invQuery, ticketQuery])

  for (const inv of pendingInvoices) {
    const conflict = (inv.pendingAction?.items || []).find((entry) =>
      wantedIds.has(String(entry?.itemId || ''))
    )
    if (conflict) {
      const pkg = conflict.packageName || nameOf(conflict.itemId) || 'đã chọn'
      return `Gói "${pkg}" đang có hóa đơn gia hạn ${inv.invoiceNumber} chờ thanh toán.`
    }
  }

  for (const tk of activeTickets) {
    const conflict = (tk.payload?.items || []).find((entry) =>
      wantedIds.has(String(entry?.itemId || ''))
    )
    if (conflict) {
      const pkg = conflict.packageName || nameOf(conflict.itemId) || 'đã chọn'
      return `Gói "${pkg}" đang có yêu cầu gia hạn ${tk.ticketNumber} chờ xử lý.`
    }
  }

  return null
}

const findPendingCancelConflict = async ({ project, itemIds = [], session = null }) => {
  const wantedIds = new Set(itemIds.map((id) => String(id)).filter(Boolean))
  if (!project?._id || wantedIds.size === 0) return null
  const query = Ticket.find({
    type: 'SERVICE_CANCEL',
    projectId: project._id,
    status: { $in: ACTIVE_PAYMENT_TICKET_STATUSES },
    $or: [{ 'payload.action': 'CANCEL' }, { 'payload.action': { $exists: false } }],
  })
    .select('ticketNumber payload.items')
    .lean()
  if (session) query.session(session)
  const cancelTickets = await query
  for (const tk of cancelTickets) {
    const conflict = (tk.payload?.items || []).find((entry) =>
      wantedIds.has(String(entry?.itemId || ''))
    )
    if (conflict) {
      const pkg = conflict.packageName || 'đã chọn'
      return `Gói "${pkg}" đang có yêu cầu hủy ${tk.ticketNumber} chờ xử lý.`
    }
  }
  return null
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
      discount: 0,
      items,
      estimatedTotal: Math.round(websiteDevFee) + estimatedTotal,
      priceDisclaimer: 'Giá tạm tính theo bảng giá hiện tại; giá chính thức lấy từ danh mục lúc thực hiện.',
    }
  }

  if (type === 'SERVICE_ADD') {
    if (!project) {
      throw httpError(StatusCodes.BAD_REQUEST, 'Ticket thêm gói dịch vụ bắt buộc phải gắn dự án.')
    }
    if (project.status === 'DRAFT') {
      throw httpError(
        StatusCodes.CONFLICT,
        'Dự án đang chờ thanh toán hóa đơn ban đầu, chưa thể yêu cầu thêm gói dịch vụ.'
      )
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
    if (project.status === 'DRAFT') {
      throw httpError(
        StatusCodes.CONFLICT,
        'Dự án đang chờ thanh toán hóa đơn ban đầu, chưa thể yêu cầu gia hạn dịch vụ.'
      )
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
      if (projectItem.status === 'PENDING_PAYMENT') {
        throw httpError(
          StatusCodes.CONFLICT,
          `Gói "${projectItem.packageName}" đang chờ thanh toán ban đầu, chưa thể yêu cầu gia hạn.`
        )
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
    const renewalConflict = await findPendingRenewalConflict({
      project,
      itemIds: items.map((entry) => entry.itemId),
    })
    if (renewalConflict) {
      throw httpError(StatusCodes.CONFLICT, renewalConflict)
    }
    const cancelConflict = await findPendingCancelConflict({
      project,
      itemIds: items.map((entry) => entry.itemId),
    })
    if (cancelConflict) {
      throw httpError(StatusCodes.CONFLICT, cancelConflict)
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
    if (project.status === 'DRAFT' || project.status === 'CANCELLED') {
      throw httpError(
        StatusCodes.CONFLICT,
        project.status === 'DRAFT'
          ? 'Dự án đang chờ thanh toán ban đầu, chưa thể yêu cầu hủy gói riêng lẻ.'
          : 'Dự án đã bị hủy, không thể tạo yêu cầu hủy / bỏ hủy gói.'
      )
    }
    if (input.action !== undefined && input.action !== 'CANCEL' && input.action !== 'UNDO_CANCEL') {
      throw httpError(StatusCodes.BAD_REQUEST, 'Hành động hủy gói không hợp lệ.')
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
      if (projectItem.status === 'PENDING_PAYMENT') {
        throw httpError(
          StatusCodes.CONFLICT,
          `Gói "${projectItem.packageName}" đang chờ thanh toán ban đầu, chưa thể yêu cầu hủy riêng lẻ.`
        )
      }
      if (action === 'CANCEL' && projectItem.status === 'CANCELLED') {
        throw httpError(
          StatusCodes.BAD_REQUEST,
          `Gói "${projectItem.packageName}" đã được hủy trước đó.`
        )
      }
      if (action === 'CANCEL' && projectItem.cancelAtEnd) {
        throw httpError(
          StatusCodes.CONFLICT,
          `Gói "${projectItem.packageName}" đã được lên lịch hủy cuối kỳ.`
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
    if (action === 'CANCEL') {
      const renewalConflict = await findPendingRenewalConflict({
        project,
        itemIds: items.map((entry) => entry.itemId),
      })
      if (renewalConflict) {
        throw httpError(StatusCodes.CONFLICT, renewalConflict)
      }
      const cancelConflict = await findPendingCancelConflict({
        project,
        itemIds: items.map((entry) => entry.itemId),
      })
      if (cancelConflict) {
        throw httpError(StatusCodes.CONFLICT, cancelConflict)
      }
    }
    return { action, items }
  }

  if (type === 'PROJECT_CANCEL') {
    if (!project) {
      throw httpError(StatusCodes.BAD_REQUEST, 'Ticket hủy dự án bắt buộc phải gắn dự án.')
    }
    const blockError = getProjectCancelByTicketError(project)
    if (blockError) {
      throw httpError(blockError.status, blockError.message)
    }
    const existing = await Ticket.exists({
      type: 'PROJECT_CANCEL',
      projectId: project._id,
      status: { $in: ACTIVE_PAYMENT_TICKET_STATUSES },
    })
    if (existing) {
      throw httpError(StatusCodes.CONFLICT, 'Dự án này đã có yêu cầu hủy đang chờ xử lý.')
    }
    const reason = safeTrimmedString(input.reason).slice(0, 500)
    return {
      projectName: project.projectName,
      previousStatus: project.status,
      itemCount: (project.serviceItems || []).length,
      ...(reason ? { reason } : {}),
    }
  }

  return null
}
