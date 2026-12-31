import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import FinancialEvent from '#models/FinancialEvent.js'
import Project from '#models/Project.js'
import Service from '#models/Service.js'
import Vendor from '#models/Vendor.js'
import Workspace from '#models/Workspace.js'
import { getWorkspaceMembersList, getLinkedWorkspace } from '#services/workspaceService.js'
import {
  computeFinancials,
  computeFinancialsFromEvents,
  addVat,
  createRenewalEvent,
  serviceCycleAmounts,
} from '#domain/financials.js'
import { getActiveProjectEvents, queryActiveEvents } from '#domain/ledger.js'
import { pickRenewalPricing } from '#domain/renewalPricing.js'
import { toIdString } from '#utils/ids.js'
import { formatDate, formatVND, unitLabel } from '#utils/format.js'
import { calculateEndDate } from '#domain/serviceDates.js'
import { formatVnDateKey } from '#utils/time.js'
import { fail } from '#utils/response.js'
import { MAX_RENEW_DURATION } from '#utils/constants.js'

// Hàm dùng chung cho các controller của dự án (dự án, gói dịch vụ, trạng thái).

// Chỉ cho phép client gửi các trường này.
// KHÔNG có 'status': trạng thái chỉ đổi qua PATCH /:id/status (kiểm tra chuyển trạng thái hợp lệ,
// bắt buộc lý do, chỉ admin được mở lại dự án đã hoàn thành / hủy).
export const PROJECT_FIELDS = [
  'customerId',
  'projectName',
  'websiteDevFee',
  'websiteDevCost',
  'discount',
  'deadline',
]

export const SERVICE_ITEM_FIELDS = [
  'serviceId',
  'vendorId',
  'packageId',
  'packageName',
  'duration',
  'durationUnit',
  'costPrice',
  'sellingPrice',
  'vatRate',
  'startDate',
  'endDate',
]

// Các trường do hệ thống quản lý, luôn giữ theo DB khi sửa dự án
export const SYSTEM_ITEM_FIELDS = [
  'isInitial',
  'status',
  'renewals',
  'reminders',
  'reminder30SentAt',
  'cancelAtEnd',
  'cancelRequestedAt',
  'cancelReason',
]

// Kiểm tra mọi serviceId / vendorId của danh sách gói đều tồn tại trong DB trước khi lưu
export const validateServiceAndVendorRefs = async (
  items = [],
  { ServiceModel = Service, VendorModel = Vendor } = {}
) => {
  if (!Array.isArray(items) || items.length === 0) return null

  const serviceIds = new Set()
  const vendorIds = new Set()
  for (const item of items) {
    const serviceId = toIdString(item?.serviceId)
    const vendorId = toIdString(item?.vendorId)
    if (!mongoose.isValidObjectId(serviceId) || !mongoose.isValidObjectId(vendorId)) {
      return 'Loại dịch vụ hoặc nhà cung cấp không hợp lệ'
    }
    serviceIds.add(serviceId)
    vendorIds.add(vendorId)
  }

  const [services, vendors] = await Promise.all([
    ServiceModel.find({ _id: { $in: [...serviceIds] } })
      .select('_id')
      .lean(),
    VendorModel.find({ _id: { $in: [...vendorIds] } })
      .select('_id')
      .lean(),
  ])

  const foundServiceIds = new Set(services.map((s) => String(s._id)))
  for (const id of serviceIds) {
    if (!foundServiceIds.has(id)) {
      return 'Không tìm thấy loại dịch vụ của gói đã chọn'
    }
  }

  const foundVendorIds = new Set(vendors.map((v) => String(v._id)))
  for (const id of vendorIds) {
    if (!foundVendorIds.has(id)) {
      return 'Không tìm thấy nhà cung cấp của gói đã chọn'
    }
  }

  return null
}

// Server là nguồn giá duy nhất: không nhận giá do client gửi.
// - Gói đã có trong dự án và không đổi gói (cùng packageId): giữ nguyên dịch vụ, nhà cung cấp, kỳ tính và giá đã lưu
//   (giá lúc mua, kể cả khi danh mục đã đổi giá).
// - Gói mới hoặc đổi sang gói khác: lấy dịch vụ, nhà cung cấp, kỳ tính, giá vốn, giá bán và VAT hiện hành
//   từ danh mục theo packageId. Tên gói do client đặt được giữ lại (gói tên miền dùng tên miền làm tên gói).
export const resolveCatalogItems = async (
  rawItems,
  { existingItems = [], ServiceModel = Service } = {}
) => {
  const existingById = new Map(existingItems.map((item) => [String(item._id), item]))

  for (const raw of rawItems) {
    const duration = Number(raw.duration)
    if (!Number.isInteger(duration) || duration < 1 || duration > MAX_RENEW_DURATION) {
      return { error: `Thời lượng gói phải là số nguyên từ 1 đến ${MAX_RENEW_DURATION}` }
    }
  }

  const needsCatalog = rawItems.map((raw) => {
    const existing = raw._id ? existingById.get(String(raw._id)) : null
    const samePackage =
      existing && toIdString(raw.packageId ?? existing.packageId) === toIdString(existing.packageId)
    return existing && samePackage ? null : toIdString(raw.packageId)
  })

  const wantedIds = [...new Set(needsCatalog.filter(Boolean))]
  if (wantedIds.some((id) => !mongoose.isValidObjectId(id))) {
    return { error: 'Gói dịch vụ không hợp lệ' }
  }
  const services =
    wantedIds.length > 0
      ? await ServiceModel.find({ 'packages._id': { $in: wantedIds } })
          .select('packages')
          .lean()
      : []
  const catalog = new Map()
  for (const service of services) {
    for (const pkg of service.packages || []) catalog.set(String(pkg._id), { service, pkg })
  }

  const items = []
  for (let index = 0; index < rawItems.length; index += 1) {
    const raw = rawItems[index]
    const packageId = needsCatalog[index]
    if (packageId === null) {
      const existing = existingById.get(String(raw._id))
      items.push({
        ...raw,
        serviceId: existing.serviceId,
        vendorId: existing.vendorId,
        packageId: existing.packageId,
        durationUnit: existing.durationUnit,
        costPrice: existing.costPrice,
        sellingPrice: existing.sellingPrice,
        vatRate: existing.vatRate,
      })
      continue
    }

    if (!packageId) return { error: 'Vui lòng chọn gói từ danh mục dịch vụ' }
    const entry = catalog.get(packageId)
    if (!entry) {
      return { error: `Gói "${raw.packageName || packageId}" không còn trong danh mục dịch vụ` }
    }
    const { service, pkg } = entry
    const packageName = typeof raw.packageName === 'string' ? raw.packageName.trim() : ''
    items.push({
      ...raw,
      serviceId: service._id,
      vendorId: pkg.vendorId,
      packageId: pkg._id,
      packageName: packageName || pkg.packageName,
      durationUnit: pkg.unitPeriod,
      costPrice: pkg.costPrice,
      sellingPrice: pkg.sellingPrice,
      vatRate: pkg.vatRate ?? 0,
    })
  }
  return { items }
}

export const pick = (source, fields) =>
  Object.fromEntries(
    fields
      .filter((f) => Object.prototype.hasOwnProperty.call(source || {}, f))
      .map((f) => [f, source[f]])
  )

export const valuesMatch = (left, right) => {
  if (left == null || right == null) return left == null && right == null
  if (left instanceof Date || right instanceof Date) {
    return new Date(left).getTime() === new Date(right).getTime()
  }
  return String(left) === String(right)
}

export const formattedValue = (value) => (value == null || value === '' ? '-' : String(value))

export const describeProjectChanges = (current, payload) => {
  const changes = []
  const projectFields = [
    ['projectName', 'Tên dự án', formattedValue],
    ['websiteDevFee', 'Phí làm web', (value) => formatVND(Number(value || 0))],
    ['websiteDevCost', 'Chi phí làm web', (value) => formatVND(Number(value || 0))],
    ['discount', 'Giảm giá', (value) => formatVND(Number(value || 0))],
  ]

  for (const [field, label, format] of projectFields) {
    if (
      Object.prototype.hasOwnProperty.call(payload, field) &&
      !valuesMatch(current[field], payload[field])
    ) {
      changes.push({
        detail: `${label}: ${format(current[field])} → ${format(payload[field])}`,
      })
    }
  }

  if (
    Object.prototype.hasOwnProperty.call(payload, 'deadline') &&
    !valuesMatch(current.deadline, payload.deadline)
  ) {
    const dayText = (value) => (value ? formatVnDateKey(value, '-') : 'chưa đặt')
    changes.push({
      detail: `Hạn bàn giao: ${dayText(current.deadline)} → ${dayText(payload.deadline)}`,
    })
  }

  if (Array.isArray(payload.serviceItems)) {
    const incomingById = new Map(
      payload.serviceItems.filter((item) => item._id).map((item) => [String(item._id), item])
    )
    const currentById = new Map(
      current.serviceItems.filter((item) => item._id).map((item) => [String(item._id), item])
    )

    for (const item of payload.serviceItems) {
      const previous = item._id ? currentById.get(String(item._id)) : null
      if (!previous) {
        changes.push({
          detail: `Thêm gói ${item.packageName} (${item.duration} ${unitLabel(item.durationUnit)}, ${formatVND(Number(item.sellingPrice || 0))}/đơn vị)`,
        })
        continue
      }

      const itemChanges = []
      for (const [field, label] of [
        ['serviceId', 'Loại dịch vụ'],
        ['vendorId', 'Nhà cung cấp'],
        ['packageId', 'Mã gói'],
      ]) {
        if (!valuesMatch(previous[field], item[field])) {
          itemChanges.push(
            `${label}: ${formattedValue(previous[field])} → ${formattedValue(item[field])}`
          )
        }
      }
      if (!valuesMatch(previous.packageName, item.packageName)) {
        itemChanges.push(
          `Tên gói: ${formattedValue(previous.packageName)} → ${formattedValue(item.packageName)}`
        )
      }
      if (
        !valuesMatch(previous.duration, item.duration) ||
        !valuesMatch(previous.durationUnit, item.durationUnit)
      ) {
        itemChanges.push(
          `Thời lượng: ${previous.duration} ${unitLabel(previous.durationUnit)} → ${item.duration} ${unitLabel(item.durationUnit)}`
        )
      }
      for (const [field, label] of [
        ['costPrice', 'Giá vốn'],
        ['sellingPrice', 'Giá bán'],
      ]) {
        if (!valuesMatch(previous[field], item[field])) {
          itemChanges.push(
            `${label}: ${formatVND(Number(previous[field] || 0))} → ${formatVND(Number(item[field] || 0))}`
          )
        }
      }
      if (!valuesMatch(previous.vatRate, item.vatRate)) {
        itemChanges.push(`VAT: ${previous.vatRate || 0}% → ${item.vatRate || 0}%`)
      }
      if (!valuesMatch(previous.startDate, item.startDate)) {
        itemChanges.push(
          `Ngày bắt đầu: ${formatDate(previous.startDate)} → ${formatDate(item.startDate)}`
        )
      }
      if (!valuesMatch(previous.endDate, item.endDate)) {
        itemChanges.push(
          `Ngày kết thúc: ${formatDate(previous.endDate)} → ${formatDate(item.endDate)}`
        )
      }

      if (itemChanges.length > 0) {
        changes.push({
          detail: `Cập nhật gói ${item.packageName}: ${itemChanges.join('; ')}`,
        })
      }
    }

    for (const item of current.serviceItems) {
      if (item._id && !incomingById.has(String(item._id))) {
        changes.push({ detail: `Bỏ gói ${item.packageName}` })
      }
    }
  }

  return changes
}

export const populateProject = (query) =>
  query
    .populate('customerId', 'fullName phone email address')
    .populate('leadId', 'displayName username email')
    .populate('serviceItems.serviceId', 'name code')
    .populate('serviceItems.vendorId', 'name taxCode')

export const loadActiveLedgerByProject = async (projectIds = []) => {
  const byProject = new Map()
  if (projectIds.length === 0) return byProject

  const events = await queryActiveEvents(
    { projectId: { $in: projectIds } },
    {
      projection: {
        projectId: 1,
        eventType: 1,
        isInitial: 1,
        serviceItemId: 1,
        lines: 1,
      },
    }
  )
  for (const event of events) {
    const key = String(event.projectId)
    if (!byProject.has(key)) byProject.set(key, [])
    byProject.get(key).push(event)
  }
  return byProject
}

export const withFinancials = (project, ledgerEvents = null) => {
  const plain = typeof project.toObject === 'function' ? project.toObject() : { ...project }

  if (Array.isArray(ledgerEvents) && ledgerEvents.length > 0) {
    const addedItemIds = new Set(
      ledgerEvents
        .filter((ev) => ev.eventType === 'SALE' && !ev.isInitial)
        .map((ev) => String(ev.serviceItemId || ev.lines?.[0]?.serviceItemId || ''))
        .filter(Boolean)
    )
    if (addedItemIds.size > 0 && Array.isArray(plain.serviceItems)) {
      plain.serviceItems = plain.serviceItems.map((item) => ({
        ...item,
        isInitial: item.isInitial !== false && !addedItemIds.has(String(item._id)),
      }))
    }
    return {
      ...plain,
      financials: computeFinancialsFromEvents(ledgerEvents),
    }
  }

  return {
    ...plain,
    financials: computeFinancials(
      plain.websiteDevFee,
      plain.discount,
      plain.serviceItems,
      plain.websiteDevCost
    ),
  }
}

// Thành viên giờ thuộc workspace: trả danh sách của workspace đang liên kết với dự án
// (rỗng nếu dự án chưa có workspace). Giữ tên hàm và dạng dữ liệu cũ để code gọi không phải đổi.
export const getProjectMembersList = async (projectId, { includeEmail = true } = {}) => {
  const workspace = await Workspace.findOne({ projectId, archivedAt: null }).select('_id').lean()
  return workspace ? getWorkspaceMembersList(workspace._id, { includeEmail }) : []
}

// Trả về dự án đã populate; financials nằm trong data (và lặp ở ngoài để tương thích FE cũ)
export const respondWithProject = async (res, projectId, status = StatusCodes.OK, extra = {}) => {
  const fresh = await populateProject(Project.findById(projectId))
  const [members, workspace, activeEvents] = await Promise.all([
    getProjectMembersList(projectId),
    getLinkedWorkspace(projectId),
    getActiveProjectEvents(projectId),
  ])
  const [withPricing] = await attachRenewalPricing([withFinancials(fresh, activeEvents)])
  const data = {
    ...withPricing,
    members,
    workspace: workspace ? { _id: workspace._id, name: workspace.name } : null,
  }
  return res.status(status).json({ success: true, data, financials: data.financials, ...extra })
}

// Lấy dự án + gói từ params, trả null nếu không có (đã gửi response lỗi)
export const loadProjectAndItem = async (req, res) => {
  const project = await Project.findOne({ _id: req.params.id, archivedAt: null })
  if (!project) {
    fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
    return null
  }
  const item = project.serviceItems.id(req.params.itemId)
  if (!item) {
    fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy gói dịch vụ trong dự án')
    return null
  }
  return { project, item }
}

export { pickRenewalPricing }

export const resolveRenewalPricing = async (item, { ServiceModel = Service } = {}) => {
  const serviceId = toIdString(item.serviceId)
  if (!mongoose.isValidObjectId(serviceId)) return pickRenewalPricing(item)
  const service = await ServiceModel.findById(serviceId).select('packages').lean()
  return pickRenewalPricing(item, service?.packages)
}

// Gắn `renewalPricing` (giá hiện hành của gói) vào từng gói của các dự án trả về client,
// để danh sách gói đăng ký và modal gia hạn luôn hiển thị giá mới. `item.sellingPrice` giữ nguyên
// giá lúc mua (dùng cho sổ cái và API cập nhật dự án). Chỉ cần một truy vấn cho cả danh sách dự án.
export const attachRenewalPricing = async (projects, { ServiceModel = Service } = {}) => {
  const items = projects.flatMap((project) => project.serviceItems || [])
  const serviceIds = [
    ...new Set(items.map((item) => toIdString(item.serviceId)).filter(mongoose.isValidObjectId)),
  ]
  const services =
    serviceIds.length > 0
      ? await ServiceModel.find({ _id: { $in: serviceIds } })
          .select('packages')
          .lean()
      : []
  const packagesByService = new Map(services.map((svc) => [String(svc._id), svc.packages || []]))

  for (const project of projects) {
    if (!Array.isArray(project.serviceItems)) continue
    project.serviceItems = project.serviceItems.map((item) => ({
      ...item,
      renewalPricing: pickRenewalPricing(item, packagesByService.get(toIdString(item.serviceId))),
    }))
  }
  return projects
}

// Bấm đúp / gửi lại yêu cầu: cùng gói, cùng thời lượng, vừa gia hạn cách đây vài giây
const DUPLICATE_RENEWAL_WINDOW_MS = 10 * 1000

export const isDuplicateRenewal = (item, duration, now = new Date()) => {
  const last = item?.renewals?.[item.renewals.length - 1]
  if (!last?.renewedAt || Number(last.duration) !== Number(duration)) return false
  return now.getTime() - new Date(last.renewedAt).getTime() < DUPLICATE_RENEWAL_WINDOW_MS
}

export const applyRenewal = (project, item, duration, now, reason, updatedBy, pricing = item) => {
  const previousEnd = new Date(item.endDate)
  const base = previousEnd > now ? previousEnd : now
  const newEnd = calculateEndDate(base, duration, item.durationUnit)

  item.renewals.push({
    ...(pricing.renewalId ? { _id: pricing.renewalId } : {}),
    duration,
    durationUnit: item.durationUnit,
    costPrice: pricing.costPrice,
    sellingPrice: pricing.sellingPrice,
    vatRate: pricing.vatRate,
    renewedAt: now,
    previousEndDate: previousEnd,
    newEndDate: newEnd,
    previousCancelRequestedAt: item.cancelAtEnd ? (item.cancelRequestedAt ?? now) : null,
    previousCancelReason: item.cancelAtEnd ? item.cancelReason : '',
  })
  const renewal = item.renewals[item.renewals.length - 1]
  // Sự kiện tài chính do người gọi ghi vào sổ cái (cùng transaction với việc lưu dự án và hóa đơn)
  const event = createRenewalEvent(item, renewal, project.customerId)

  item.endDate = newEnd
  item.status = 'ACTIVE'
  item.reminders = []
  item.reminder30SentAt = null
  item.cancelAtEnd = false
  item.cancelRequestedAt = null
  item.cancelReason = ''

  const addedTotal = Math.round(addVat(serviceCycleAmounts(renewal).revenue, renewal.vatRate))
  project.history.push({
    updatedBy,
    summary: `Gia hạn gói ${item.packageName}`,
    changes: [
      {
        detail:
          `Gia hạn thêm ${duration} ${unitLabel(item.durationUnit)}: ` +
          `hết hạn ${formatDate(previousEnd)} → ${formatDate(newEnd)}, ` +
          `cộng thêm ${formatVND(addedTotal)} (gồm VAT ${renewal.vatRate}%) vào tổng thu`,
        reason,
      },
    ],
  })

  return { item, renewal, event, duration, previousEnd, newEnd, addedTotal }
}

// Lý do do người dùng nhập kèm thao tác (gia hạn, hủy gói, ...); rỗng nếu không có
export const readReason = (body) => (typeof body?.reason === 'string' ? body.reason.trim() : '')

export const RENEW_DURATION_ERROR = `Thời lượng gia hạn phải là số nguyên từ 1 đến ${MAX_RENEW_DURATION}`
export const isValidRenewDuration = (duration) =>
  Number.isInteger(duration) && duration >= 1 && duration <= MAX_RENEW_DURATION

const UNEXPIRED_ITEM_STATUSES = new Set(['ACTIVE', 'EXPIRING_SOON'])

export const isServiceItemUnexpired = (item, now = new Date()) => {
  const status = item?.status || 'ACTIVE'
  if (!UNEXPIRED_ITEM_STATUSES.has(status)) return false
  if (!item?.endDate) return true
  const endMs = new Date(item.endDate).getTime()
  return !Number.isNaN(endMs) && endMs > now.getTime()
}

// Gói còn hiệu lực chặn yêu cầu hủy dự án: chưa CANCELLED/EXPIRED và chưa qua endDate
export const getBlockingItemsForProjectCancel = (project, now = new Date()) => {
  const nowMs = now.getTime()
  return (project?.serviceItems || []).filter((item) => {
    const status = item?.status || 'ACTIVE'
    if (status === 'CANCELLED' || status === 'EXPIRED') return false
    if (!item?.endDate) return true
    const endMs = new Date(item.endDate).getTime()
    return Number.isNaN(endMs) || endMs > nowMs
  })
}

export const getProjectCancelByTicketError = (project, now = new Date()) => {
  if (!project) return { status: StatusCodes.NOT_FOUND, message: 'Không tìm thấy dự án.' }
  if (project.status === 'CANCELLED') {
    return { status: StatusCodes.CONFLICT, message: 'Dự án đã bị hủy trước đó.' }
  }
  if (project.status === 'COMPLETED') {
    return {
      status: StatusCodes.CONFLICT,
      message: 'Dự án đã hoàn thành, không thể yêu cầu hủy.',
    }
  }
  // Dự án chưa thanh toán (DRAFT) luôn được phép yêu cầu hủy, kể cả khi có gói chờ thanh toán
  if (project.status === 'DRAFT') {
    return null
  }
  const activeItems = getBlockingItemsForProjectCancel(project, now)
  if (activeItems.length > 0) {
    const names = activeItems
      .slice(0, 5)
      .map((item) => item.packageName)
      .filter(Boolean)
      .join(', ')
    const suffix = activeItems.length > 5 ? ` và ${activeItems.length - 5} gói khác` : ''
    return {
      status: StatusCodes.CONFLICT,
      message: `Chỉ có thể hủy dự án khi tất cả gói dịch vụ đã được hủy hoặc hết hạn. Hiện còn ${activeItems.length} gói chưa kết thúc${names ? `: ${names}${suffix}` : ''}.`,
    }
  }
  return null
}

// Chỉ cho phép xóa dự án đã ở trạng thái Đã hủy và không còn gói nào chưa hết hạn
export const getDeleteProjectBlockReason = (project, now = new Date()) => {
  if (project?.status !== 'CANCELLED') {
    return 'Chỉ có thể xóa dự án đã ở trạng thái Đã hủy'
  }
  const hasUnexpiredItem = (project?.serviceItems || []).some((item) =>
    isServiceItemUnexpired(item, now)
  )
  if (hasUnexpiredItem) {
    return 'Không thể xóa dự án khi vẫn còn gói dịch vụ chưa hết hạn'
  }
  return null
}
