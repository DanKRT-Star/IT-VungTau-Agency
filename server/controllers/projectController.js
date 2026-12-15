import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Project from '#models/Project.js'
import Customer from '#models/Customer.js'
import User from '#models/User.js'
import Invoice from '#models/Invoice.js'
import ProjectMember from '#models/ProjectMember.js'
import Board from '#models/Board.js'
import Card from '#models/Card.js'
import { calculateEndDate, processExpirationReminders } from '#jobs/expirationReminderJob.js'
import { fail } from '#utils/response.js'
import { getProjectScope, roleFromScope, serializeProject } from '#utils/projectAccess.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { buildDefaultBoard } from '#utils/board.js'
import {
  buildAddedItemsInvoiceData,
  buildBatchRenewalInvoiceData,
  buildRenewalInvoiceData,
  buildSaleInvoiceData,
  makeInvoiceNumber,
} from '#utils/invoice.js'
import {
  calculateProjectInvoiceGrossTotal,
  computeFinancials,
  createFinancialAdjustmentEvent,
  createInitialSaleEvent,
  createRenewalEvent,
  createServiceSaleEvent,
  ensureFinancialEvents,
} from '#utils/financials.js'
import { applyAutoStatus } from '#utils/projectAutoStatus.js'
import { APP_TIMEZONE, formatVnDateKey, parseDeadline } from '#utils/time.js'

const formatVND = (amount) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount)
const formatDate = (date) => new Date(date).toLocaleDateString('vi-VN', { timeZone: APP_TIMEZONE })
const unitLabel = (unit) => (unit === 'YEAR' ? 'năm' : 'tháng')

// Chỉ cho phép client gửi các trường này.
// KHÔNG có 'status': trạng thái chỉ đổi qua PATCH /:id/status (kiểm tra chuyển trạng thái hợp lệ,
// bắt buộc lý do, chỉ admin được mở lại dự án đã hoàn thành / hủy).
const PROJECT_FIELDS = [
  'customerId',
  'projectName',
  'websiteDevFee',
  'websiteDevCost',
  'discount',
  'deadline',
]

const SERVICE_ITEM_FIELDS = [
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
const SYSTEM_ITEM_FIELDS = [
  'status',
  'renewals',
  'reminders',
  'reminder30SentAt',
  'cancelAtEnd',
  'cancelRequestedAt',
  'cancelReason',
]

const pick = (source, fields) =>
  Object.fromEntries(
    fields.filter((f) => Object.prototype.hasOwnProperty.call(source || {}, f)).map((f) => [f, source[f]])
  )

const valuesMatch = (left, right) => {
  if (left == null || right == null) return left == null && right == null
  if (left instanceof Date || right instanceof Date) {
    return new Date(left).getTime() === new Date(right).getTime()
  }
  return String(left) === String(right)
}

const formattedValue = (value) => (value == null || value === '' ? '-' : String(value))

const describeProjectChanges = (current, payload) => {
  const changes = []
  const projectFields = [
    ['projectName', 'Tên dự án', formattedValue],
    ['customerId', 'Mã khách hàng', formattedValue],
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

const populateProject = (query) =>
  query
    .populate('customerId', 'fullName phone email address')
    .populate('leadId', 'displayName username email')
    .populate('serviceItems.serviceId', 'name code')
    .populate('serviceItems.vendorId', 'name taxCode')

const withFinancials = (project) => ({
  ...project.toObject(),
  financials: computeFinancials(
    project.websiteDevFee,
    project.discount,
    project.serviceItems,
    project.websiteDevCost
  ),
})

const getProjectMembersList = async (projectId, { includeEmail = true } = {}) => {
  const rows = await ProjectMember.find({ projectId })
    .populate('userId', 'displayName username email role isActive')
    .sort({ createdAt: 1 })
    .lean()

  if (!includeEmail) {
    for (const row of rows) if (row.userId) delete row.userId.email
  }

  return rows.map((row) => ({
    _id: row._id,
    role: row.role,
    createdAt: row.createdAt,
    user: row.userId,
  }))
}

// Trả về dự án đã populate; financials nằm trong data (và lặp ở ngoài để tương thích FE cũ)
const respondWithProject = async (res, projectId, status = StatusCodes.OK) => {
  const fresh = await populateProject(Project.findById(projectId))
  const members = await getProjectMembersList(projectId)
  const data = { ...withFinancials(fresh), members }
  return res.status(status).json({ success: true, data, financials: data.financials })
}

const createProject = async (req, res, next) => {
  try {
    const { serviceItems = [] } = req.body
    if (!Array.isArray(serviceItems)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Danh sách gói dịch vụ không hợp lệ')
    }
    const base = pick(req.body, PROJECT_FIELDS)
    if (Object.hasOwn(base, 'deadline')) {
      const parsed = parseDeadline(base.deadline)
      if (parsed.error) {
        return fail(res, StatusCodes.BAD_REQUEST, 'Hạn bàn giao không hợp lệ')
      }
      base.deadline = parsed.value
    }
    const customer = mongoose.isValidObjectId(base.customerId)
      ? await Customer.findById(base.customerId)
      : null
    if (!customer) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng')
    }

    // PM tạo dự án thì tự làm lead; admin có thể chọn một PM đang hoạt động (hoặc để trống)
    const leadId = req.user.role === 'pm' ? req.user._id : req.body.leadId || null
    if (
      leadId &&
      (!mongoose.isValidObjectId(leadId) ||
        !(await User.exists({ _id: leadId, role: 'pm', isActive: true })))
    ) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Người phụ trách phải là PM đang hoạt động')
    }

    const normalizedItems = serviceItems.map((rawItem) => {
      const item = pick(rawItem, SERVICE_ITEM_FIELDS)
      const start = item.startDate ? new Date(item.startDate) : new Date()
      const end = calculateEndDate(start, item.duration, item.durationUnit)
      return {
        ...item,
        startDate: start,
        endDate: end,
        status: 'ACTIVE',
        reminder30SentAt: null,
      }
    })

    const discount = Number(base.discount ?? 0)
    const invoiceGrossTotal = calculateProjectInvoiceGrossTotal({
      websiteDevFee: base.websiteDevFee ?? 0,
      serviceItems: normalizedItems,
    })
    if (discount > invoiceGrossTotal) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Giảm giá không được lớn hơn tổng hóa đơn')
    }

    // Không có phí làm web và không có gói nào ngay từ đầu: dự án nháp
    if (Number(base.websiteDevFee ?? 0) <= 0 && normalizedItems.length === 0) {
      base.status = 'DRAFT'
    }

    const soldAt = new Date()
    const project = new Project({
      ...base,
      leadId,
      websiteDevFee: base.websiteDevFee ?? 0,
      discount: base.discount ?? 0,
      serviceItems: normalizedItems,
      createdAt: soldAt,
      updatedAt: soldAt,
    })
    project.financialEvents.push(createInitialSaleEvent(project, soldAt))
    const invoice = new Invoice(buildSaleInvoiceData(project, customer, soldAt))
    invoice.invoiceNumber = makeInvoiceNumber(invoice._id, soldAt)
    await mongoose.connection.transaction(async (session) => {
      await project.save({ session })
      await invoice.save({ session })
      // Mỗi dự án có một Board với 4 cột mặc định, tạo cùng transaction để không có dự án thiếu bảng
      await Board.create([buildDefaultBoard(project._id, req.user?._id)], { session })
    })

    await recordAuditLog({
      req,
      action: 'PROJECT_CREATE',
      targetType: 'Project',
      targetId: project._id,
      targetName: project.projectName,
      summary: `Tạo dự án "${project.projectName}"`,
      details: {
        projectName: project.projectName,
        customerId: project.customerId,
        itemCount: project.serviceItems.length,
        changes: [
          { field: 'projectName', before: null, after: project.projectName },
          { field: 'customerId', before: null, after: project.customerId },
          { field: 'websiteDevFee', before: null, after: project.websiteDevFee },
          { field: 'websiteDevCost', before: null, after: project.websiteDevCost },
          { field: 'discount', before: null, after: project.discount },
          ...project.serviceItems.map((item, index) => ({
            field: `Gói dịch vụ ${index + 1}`,
            before: null,
            after:
              `${item.packageName}: ${item.duration} ${unitLabel(item.durationUnit)}, ` +
              `${formatVND(Number(item.sellingPrice || 0))}/đơn vị`,
          })),
        ],
      },
    })

    return respondWithProject(res, project._id, StatusCodes.CREATED)
  } catch (error) {
    next(error)
  }
}

const getProjects = async (req, res, next) => {
  try {
    // Admin thấy tất cả; PM/dev chỉ thấy dự án mình phụ trách hoặc được mời.
    // Bỏ financialEvents và history khỏi danh sách để nhẹ hơn.
    const { filter } = await getProjectScope(req.user)
    const projects = await populateProject(
      Project.find({ archivedAt: null, ...filter }).select('-financialEvents -history -statusHistory')
    ).sort({ createdAt: -1 })

    return res.status(StatusCodes.OK).json({
      success: true,
      data: projects.map((p) => serializeProject(withFinancials(p), roleFromScope(req.user, p))),
    })
  } catch (error) {
    next(error)
  }
}

const getProjectById = async (req, res, next) => {
  try {
    const project = await populateProject(
      Project.findOne({ _id: req.params.id, archivedAt: null })
    )
    if (!project) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
    }
    const members = await getProjectMembersList(project._id, {
      includeEmail: req.projectAccess.role !== 'MEMBER',
    })
    const serialized = serializeProject(withFinancials(project), req.projectAccess.role)

    return res.status(StatusCodes.OK).json({
      success: true,
      data: { ...serialized, members },
    })
  } catch (error) {
    next(error)
  }
}

const updateProject = async (req, res, next) => {
  try {
    const current = await Project.findOne({ _id: req.params.id, archivedAt: null })
    if (!current) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
    }

    ensureFinancialEvents(current)
    const previousFinancialState = {
      customerId: current.customerId,
      websiteDevFee: current.websiteDevFee,
      websiteDevCost: current.websiteDevCost,
      discount: current.discount,
      serviceItems: current.serviceItems.map((item) => item.toObject()),
    }
    const existingItemIds = new Set(current.serviceItems.map((item) => String(item._id)))
    const payload = pick(req.body, PROJECT_FIELDS)
    if (Object.hasOwn(payload, 'deadline')) {
      const parsed = parseDeadline(payload.deadline)
      if (parsed.error) {
        return fail(res, StatusCodes.BAD_REQUEST, 'Hạn bàn giao không hợp lệ')
      }
      payload.deadline = parsed.value
    }
    if (
      Object.prototype.hasOwnProperty.call(payload, 'customerId') &&
      (!mongoose.isValidObjectId(payload.customerId) ||
        !(await Customer.exists({ _id: payload.customerId })))
    ) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng')
    }
    const reason =
      typeof req.body.defaultReason === 'string' ? req.body.defaultReason.trim() : ''

    if (Array.isArray(req.body.serviceItems)) {
      payload.serviceItems = req.body.serviceItems.map((rawItem) => {
        const item = pick(rawItem, [...SERVICE_ITEM_FIELDS, '_id'])
        const start = item.startDate ? new Date(item.startDate) : new Date()
        const end = item.endDate
          ? new Date(item.endDate)
          : calculateEndDate(start, item.duration, item.durationUnit)

        // Gói đã có: giữ nguyên các trường hệ thống theo DB. Gói mới: bắt đầu ở ACTIVE.
        const existing = item._id ? current.serviceItems.id(item._id) : null
        const kept = existing
          ? pick(existing.toObject(), SYSTEM_ITEM_FIELDS)
          : { status: 'ACTIVE' }

        return { ...item, ...kept, startDate: start, endDate: end }
      })

      // Gói đã phát sinh doanh thu và hóa đơn thì không được xóa khỏi dự án (số liệu thống kê sẽ lệch).
      // Muốn dừng một gói thì dùng chức năng hủy gói.
      const keptItemIds = new Set(
        payload.serviceItems.filter((item) => item._id).map((item) => String(item._id))
      )
      const removedItem = current.serviceItems.find((item) => !keptItemIds.has(String(item._id)))
      if (removedItem) {
        return fail(
          res,
          StatusCodes.CONFLICT,
          `Không thể xóa gói "${removedItem.packageName}" vì đã phát sinh doanh thu và hóa đơn. Hãy dùng chức năng hủy gói.`
        )
      }
    }

    const financialFieldsChanged =
      Object.prototype.hasOwnProperty.call(payload, 'websiteDevFee') ||
      Object.prototype.hasOwnProperty.call(payload, 'discount') ||
      Array.isArray(payload.serviceItems)
    if (financialFieldsChanged) {
      const invoiceGrossTotal = calculateProjectInvoiceGrossTotal({
        websiteDevFee: payload.websiteDevFee ?? current.websiteDevFee,
        serviceItems: payload.serviceItems ?? current.serviceItems,
      })
      if (Number(payload.discount ?? current.discount) > invoiceGrossTotal) {
        return fail(res, StatusCodes.BAD_REQUEST, 'Giảm giá không được lớn hơn tổng hóa đơn')
      }
    }

    // Chỉ admin được đổi người phụ trách (lead); lead cũ được giữ lại làm thành viên
    let leadChange = null
    if (Object.prototype.hasOwnProperty.call(req.body, 'leadId') && req.user.role === 'admin') {
      const nextLeadId = req.body.leadId || null
      if (
        nextLeadId &&
        (!mongoose.isValidObjectId(nextLeadId) ||
          !(await User.exists({ _id: nextLeadId, role: 'pm', isActive: true })))
      ) {
        return fail(res, StatusCodes.BAD_REQUEST, 'Người phụ trách phải là PM đang hoạt động')
      }
      if (String(nextLeadId ?? '') !== String(current.leadId ?? '')) {
        const ids = [current.leadId, nextLeadId].filter(Boolean)
        const users = await User.find({ _id: { $in: ids } }).select('displayName username').lean()
        const nameOf = (id) => {
          const user = id && users.find((u) => String(u._id) === String(id))
          return user ? user.displayName || user.username : '-'
        }
        leadChange = {
          previousLeadId: current.leadId,
          nextLeadId,
          detail: `Người phụ trách: ${nameOf(current.leadId)} → ${nameOf(nextLeadId)}`,
        }
        payload.leadId = nextLeadId
      }
    }

    const changes = describeProjectChanges(current, payload)
    if (leadChange) changes.push({ detail: leadChange.detail })
    current.set(payload)
    applyAutoStatus(current)
    const adjustment = createFinancialAdjustmentEvent(
      previousFinancialState,
      current,
      new Date()
    )
    if (adjustment) current.financialEvents.push(adjustment)
    for (const item of current.serviceItems) {
      if (!existingItemIds.has(String(item._id))) {
        current.financialEvents.push(
          createServiceSaleEvent(item, current.customerId, new Date())
        )
      }
    }
    if (changes.length > 0) {
      current.history.push({
        updatedBy: req.user?.displayName || 'Hệ thống',
        summary: 'Cập nhật dự án',
        changes: changes.map((change) => ({ ...change, reason })),
      })
    }

    // Gói thêm mới cũng phải có hóa đơn (giống lúc tạo dự án và gia hạn), nếu không doanh thu không khớp hóa đơn
    const addedItems = current.serviceItems.filter((item) => !existingItemIds.has(String(item._id)))
    let addedInvoice = null
    if (addedItems.length > 0) {
      const invoiceCustomer = await Customer.findById(current.customerId)
      if (!invoiceCustomer) {
        return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng của dự án')
      }
      const issuedAt = new Date()
      addedInvoice = new Invoice(
        buildAddedItemsInvoiceData(current, invoiceCustomer, addedItems, issuedAt)
      )
      addedInvoice.invoiceNumber = makeInvoiceNumber(addedInvoice._id, issuedAt)
    }

    if (addedInvoice) {
      await mongoose.connection.transaction(async (session) => {
        await current.save({ session })
        await addedInvoice.save({ session })
      })
    } else {
      await current.save()
    }

    if (leadChange) {
      if (leadChange.nextLeadId) {
        // Lead không có bản ghi ProjectMember, tránh trùng vai trò
        await ProjectMember.deleteOne({ projectId: current._id, userId: leadChange.nextLeadId })
      }
      if (leadChange.previousLeadId) {
        await ProjectMember.updateOne(
          { projectId: current._id, userId: leadChange.previousLeadId },
          { $setOnInsert: { role: 'MEMBER', invitedBy: req.user._id } },
          { upsert: true }
        )
      }
    }

    if (changes.length > 0 || reason) {
      await recordAuditLog({
        req,
        action: 'PROJECT_UPDATE',
        targetType: 'Project',
        targetId: current._id,
        targetName: current.projectName,
        summary: `Cập nhật dự án "${current.projectName}" (${changes.length} thay đổi)`,
        reason: reason || null,
        details: {
          projectName: current.projectName,
          changes: changes.map((change) => change.detail),
        },
      })
    }

    return respondWithProject(res, current._id)
  } catch (error) {
    next(error)
  }
}

const deleteProject = async (req, res, next) => {
  try {
    const project = await Project.findOne({ _id: req.params.id, archivedAt: null })
    if (!project) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
    }
    ensureFinancialEvents(project)
    project.archivedAt = new Date()
    await project.save()
    await recordAuditLog({
      req,
      action: 'PROJECT_DELETE',
      targetType: 'Project',
      targetId: project._id,
      targetName: project.projectName,
      summary: `Xóa dự án "${project.projectName}"`,
      details: {
        projectName: project.projectName,
        customerId: project.customerId,
        itemCount: project.serviceItems?.length || 0,
        changes: [
          { field: 'projectName', before: project.projectName, after: null },
          { field: 'customerId', before: project.customerId, after: null },
          { field: 'websiteDevFee', before: project.websiteDevFee, after: null },
          { field: 'websiteDevCost', before: project.websiteDevCost, after: null },
          { field: 'discount', before: project.discount, after: null },
          ...(project.serviceItems || []).map((item, index) => ({
            field: `Gói dịch vụ ${index + 1}`,
            before:
              `${item.packageName}: ${item.duration} ${unitLabel(item.durationUnit)}, ` +
              `${formatVND(Number(item.sellingPrice || 0))}/đơn vị`,
            after: null,
          })),
        ],
      },
    })
    return res.status(StatusCodes.OK).json({
      success: true,
      message: 'Đã xóa dự án',
    })
  } catch (error) {
    next(error)
  }
}

// Lấy dự án + gói từ params, trả null nếu không có (đã gửi response lỗi)
const loadProjectAndItem = async (req, res) => {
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

const applyRenewal = (project, item, duration, now, reason, updatedBy) => {
  const previousEnd = new Date(item.endDate)
  const base = previousEnd > now ? previousEnd : now
  const newEnd = calculateEndDate(base, duration, item.durationUnit)

  item.renewals.push({
    duration,
    durationUnit: item.durationUnit,
    costPrice: item.costPrice,
    sellingPrice: item.sellingPrice,
    vatRate: item.vatRate,
    renewedAt: now,
    previousEndDate: previousEnd,
    newEndDate: newEnd,
  })
  const renewal = item.renewals[item.renewals.length - 1]
  project.financialEvents.push(createRenewalEvent(item, renewal, project.customerId))

  item.endDate = newEnd
  item.status = 'ACTIVE'
  item.reminders = []
  item.reminder30SentAt = null
  item.cancelAtEnd = false
  item.cancelRequestedAt = null
  item.cancelReason = ''

  const addedTotal = Math.round(item.sellingPrice * duration * (1 + item.vatRate / 100))
  project.history.push({
    updatedBy,
    summary: `Gia hạn gói ${item.packageName}`,
    changes: [
      {
        detail:
          `Gia hạn thêm ${duration} ${unitLabel(item.durationUnit)}: ` +
          `hết hạn ${formatDate(previousEnd)} → ${formatDate(newEnd)}, ` +
          `cộng thêm ${formatVND(addedTotal)} (gồm VAT ${item.vatRate}%) vào tổng thu`,
        reason,
      },
    ],
  })

  return { item, renewal, duration, previousEnd, newEnd, addedTotal }
}

// POST /projects/:id/items/:itemId/renew   body: { duration, reason? }
const renewServiceItem = async (req, res, next) => {
  try {
    const found = await loadProjectAndItem(req, res)
    if (!found) return
    const { project, item } = found
    ensureFinancialEvents(project)
    const customer = await Customer.findById(project.customerId)
    if (!customer) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng của dự án')
    }

    if (item.status === 'CANCELLED') {
      return fail(res, StatusCodes.BAD_REQUEST, 'Gói đã bị hủy, không thể gia hạn')
    }

    const duration = Number(req.body.duration)
    if (!Number.isInteger(duration) || duration < 1 || duration > 120) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Thời lượng gia hạn phải là số nguyên từ 1 đến 120')
    }

    const now = new Date()
    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : ''
    const renewalResult = applyRenewal(
      project,
      item,
      duration,
      now,
      reason,
      req.user?.displayName || 'Hệ thống'
    )
    const { renewal, previousEnd, newEnd, addedTotal } = renewalResult

    applyAutoStatus(project)
    const invoice = new Invoice(
      buildRenewalInvoiceData(project, customer, item, renewal, now)
    )
    invoice.invoiceNumber = makeInvoiceNumber(invoice._id, now)
    await mongoose.connection.transaction(async (session) => {
      await project.save({ session })
      await invoice.save({ session })
    })
    await recordAuditLog({
      req,
      action: 'SERVICE_ITEM_RENEW',
      targetType: 'Project',
      targetId: project._id,
      targetName: `${project.projectName} / ${item.packageName}`,
      summary: `Gia hạn gói "${item.packageName}" thêm ${duration} ${unitLabel(item.durationUnit)}`,
      reason: reason || null,
      details: {
        itemId: item._id,
        packageName: item.packageName,
        durationAdded: duration,
        durationUnit: item.durationUnit,
        previousEndDate: previousEnd,
        newEndDate: newEnd,
        addedTotal,
        vatRate: item.vatRate,
      },
    })
    return respondWithProject(res, project._id)
  } catch (error) {
    next(error)
  }
}

// POST /projects/:id/items/renew   body: { items: [{ itemId, duration }], reason? }
const renewServiceItems = async (req, res, next) => {
  try {
    const project = await Project.findOne({ _id: req.params.id, archivedAt: null })
    if (!project) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')

    const customer = await Customer.findById(project.customerId)
    if (!customer) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng của dự án')
    }

    const requestedItems = req.body.items
    if (!Array.isArray(requestedItems) || requestedItems.length === 0) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Cần chọn ít nhất một gói để gia hạn')
    }

    const seenItemIds = new Set()
    const itemsToRenew = []
    for (const requested of requestedItems) {
      const itemId = String(requested?.itemId || '')
      const duration = Number(requested?.duration)
      if (!itemId || seenItemIds.has(itemId)) {
        return fail(res, StatusCodes.BAD_REQUEST, 'Danh sách gói gia hạn không hợp lệ')
      }
      seenItemIds.add(itemId)

      if (!Number.isInteger(duration) || duration < 1 || duration > 120) {
        return fail(res, StatusCodes.BAD_REQUEST, 'Thời lượng gia hạn phải là số nguyên từ 1 đến 120')
      }

      const item = project.serviceItems.id(itemId)
      if (!item) {
        return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy gói dịch vụ trong dự án')
      }
      if (item.status === 'CANCELLED') {
        return fail(res, StatusCodes.BAD_REQUEST, `Gói "${item.packageName}" đã bị hủy, không thể gia hạn`)
      }
      itemsToRenew.push({ item, duration })
    }

    ensureFinancialEvents(project)
    const now = new Date()
    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : ''
    const renewalResults = itemsToRenew.map(({ item, duration }) =>
      applyRenewal(
        project,
        item,
        duration,
        now,
        reason,
        req.user?.displayName || 'Hệ thống'
      )
    )

    applyAutoStatus(project)
    const invoice = new Invoice(
      buildBatchRenewalInvoiceData(
        project,
        customer,
        renewalResults.map(({ item, renewal }) => ({ item, renewal })),
        now
      )
    )
    invoice.invoiceNumber = makeInvoiceNumber(invoice._id, now)
    await mongoose.connection.transaction(async (session) => {
      await project.save({ session })
      await invoice.save({ session })
    })

    for (const result of renewalResults) {
      await recordAuditLog({
        req,
        action: 'SERVICE_ITEM_RENEW',
        targetType: 'Project',
        targetId: project._id,
        targetName: `${project.projectName} / ${result.item.packageName}`,
        summary: `Gia hạn gói "${result.item.packageName}" thêm ${result.duration} ${unitLabel(result.item.durationUnit)}`,
        reason: reason || null,
        details: {
          itemId: result.item._id,
          packageName: result.item.packageName,
          durationAdded: result.duration,
          durationUnit: result.item.durationUnit,
          previousEndDate: result.previousEnd,
          newEndDate: result.newEnd,
          addedTotal: result.addedTotal,
          vatRate: result.item.vatRate,
          invoiceNumber: invoice.invoiceNumber,
        },
      })
    }

    return respondWithProject(res, project._id)
  } catch (error) {
    next(error)
  }
}

// POST /projects/:id/items/:itemId/cancel   body: { reason? }
const cancelServiceItem = async (req, res, next) => {
  try {
    const found = await loadProjectAndItem(req, res)
    if (!found) return
    const { project, item } = found

    const isExpired = item.status === 'EXPIRED'
    if (!['ACTIVE', 'EXPIRING_SOON', 'EXPIRED'].includes(item.status)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Chỉ hủy được gói đang sử dụng hoặc đã hết hạn')
    }
    if (!isExpired && item.cancelAtEnd) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Gói này đã được báo hủy rồi')
    }

    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : ''
    item.cancelRequestedAt = new Date()
    item.cancelReason = reason
    if (isExpired) {
      // Gói đã hết hạn: xác nhận hủy ngay
      item.status = 'CANCELLED'
      item.cancelAtEnd = false
    } else {
      item.cancelAtEnd = true
    }

    project.history.push({
      updatedBy: req.user?.displayName || 'Hệ thống',
      summary: `Hủy gói ${item.packageName}`,
      changes: [
        {
          detail: isExpired
            ? 'Gói đã hết hạn và được xác nhận hủy'
            : `Gói vẫn hoạt động đến ${formatDate(item.endDate)}, sau đó sẽ bị hủy và không nhắc gia hạn`,
          reason,
        },
      ],
    })

    applyAutoStatus(project)
    await project.save()
    await recordAuditLog({
      req,
      action: 'SERVICE_ITEM_CANCEL',
      targetType: 'Project',
      targetId: project._id,
      targetName: `${project.projectName} / ${item.packageName}`,
      summary: `Yêu cầu hủy gói "${item.packageName}" thuộc dự án "${project.projectName}"`,
      reason: reason || null,
      details: {
        itemId: item._id,
        packageName: item.packageName,
        effectiveEndDate: item.endDate,
        cancelAtEnd: item.cancelAtEnd,
        cancelledNow: isExpired,
      },
    })
    return respondWithProject(res, project._id)
  } catch (error) {
    next(error)
  }
}

// POST /projects/:id/items/:itemId/undo-cancel   body: { reason? }
const undoCancelServiceItem = async (req, res, next) => {
  try {
    const found = await loadProjectAndItem(req, res)
    if (!found) return
    const { project, item } = found

    if (!item.cancelAtEnd || !['ACTIVE', 'EXPIRING_SOON'].includes(item.status)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Gói này không có yêu cầu hủy để bỏ')
    }

    item.cancelAtEnd = false
    item.cancelRequestedAt = null
    item.cancelReason = ''

    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : ''
    project.history.push({
      updatedBy: req.user?.displayName || 'Hệ thống',
      summary: `Bỏ yêu cầu hủy gói ${item.packageName}`,
      changes: [
        {
          detail: `Gói tiếp tục được nhắc hạn bình thường (hết hạn ${formatDate(item.endDate)})`,
          reason,
        },
      ],
    })

    await project.save()
    await recordAuditLog({
      req,
      action: 'SERVICE_ITEM_UNDO_CANCEL',
      targetType: 'Project',
      targetId: project._id,
      targetName: `${project.projectName} / ${item.packageName}`,
      summary: `Bỏ yêu cầu hủy gói "${item.packageName}" thuộc dự án "${project.projectName}"`,
      reason: reason || null,
      details: {
        itemId: item._id,
        packageName: item.packageName,
        endDate: item.endDate,
        cancelAtEnd: false,
      },
    })
    return respondWithProject(res, project._id)
  } catch (error) {
    next(error)
  }
}

const runReminderCheck = async (req, res, next) => {
  try {
    const s = await processExpirationReminders()
    const parts = [
      `Đã gửi ${s.sent} email`,
      s.failed && `${s.failed} gói gửi lỗi`,
      s.alreadySent && `${s.alreadySent} gói đã nhắc mốc này rồi`,
      s.notYet && `${s.notYet} gói chưa đến hạn nhắc (còn hơn 30 ngày)`,
      s.noEmail && `${s.noEmail} gói bỏ qua vì khách chưa có email`,
      s.scheduledCancel && `${s.scheduledCancel} gói đã báo hủy nên không nhắc`,
      s.expired && `${s.expired} gói chuyển sang hết hạn`,
      s.cancelled && `${s.cancelled} gói được hủy do đến hạn`,
      s.paused &&
        `${s.paused} dự án bị tạm dừng (${s.pausedMailed} mail đã gửi` +
          `${s.pausedNoEmail ? `, ${s.pausedNoEmail} khách chưa có email` : ''}` +
          `${s.pausedMailFailed ? `, ${s.pausedMailFailed} mail lỗi` : ''})`,
      s.resumed && `${s.resumed} dự án được kích hoạt lại`,
      s.autoCancelled && `${s.autoCancelled} dự án tự chuyển sang đã hủy`,
    ].filter(Boolean)

    return res.status(StatusCodes.OK).json({
      success: true,
      message: parts.join(', '),
      data: s,
    })
  } catch (error) {
    next(error)
  }
}

// POST /api/v1/projects/:id/members   body: { userId, role? }
const addProjectMember = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
    }

    const project = await Project.findOne({ _id: req.params.id, archivedAt: null })
    if (!project) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
    }

    const { userId } = req.body || {}
    const memberRole = req.body?.role === 'VIEWER' ? 'VIEWER' : 'MEMBER'

    if (!userId || !mongoose.isValidObjectId(userId)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'userId không hợp lệ')
    }

    const targetUser = await User.findOne({ _id: userId, isActive: true }).select(
      '_id username displayName role'
    )
    if (!targetUser) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        'Không tìm thấy người dùng hoặc tài khoản đang bị khóa'
      )
    }

    if (targetUser.role === 'admin') {
      return fail(res, StatusCodes.BAD_REQUEST, 'Quản trị viên đã có toàn quyền trên mọi dự án')
    }

    if (project.leadId && String(project.leadId) === String(targetUser._id)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Người này đã là quản lý dự án (lead)')
    }

    const existing = await ProjectMember.findOne({
      projectId: project._id,
      userId: targetUser._id,
    })
    if (existing) {
      return fail(res, StatusCodes.CONFLICT, 'Người dùng đã có trong dự án')
    }

    const member = await ProjectMember.create({
      projectId: project._id,
      userId: targetUser._id,
      role: memberRole,
      invitedBy: req.user?._id || null,
    })

    const memberName = targetUser.displayName || targetUser.username
    await Project.updateOne(
      { _id: project._id },
      {
        $push: {
          history: {
            updatedBy: req.user?.displayName || 'Hệ thống',
            summary: `Thêm thành viên ${memberName}`,
            changes: [{ detail: `Thêm ${memberName} vào dự án với vai trò ${memberRole}` }],
          },
        },
      }
    )

    await recordAuditLog({
      req,
      action: 'PROJECT_MEMBER_ADD',
      targetType: 'Project',
      targetId: project._id,
      targetName: project.projectName,
      summary: `Thêm thành viên "${memberName}" vào dự án "${project.projectName}"`,
      details: {
        projectId: project._id,
        userId: targetUser._id,
        role: memberRole,
      },
    })

    return res.status(StatusCodes.CREATED).json({
      success: true,
      data: member,
    })
  } catch (error) {
    if (error?.code === 11000) {
      return fail(res, StatusCodes.CONFLICT, 'Người dùng đã có trong dự án')
    }
    next(error)
  }
}

// DELETE /api/v1/projects/:id/members/:memberId
const removeProjectMember = async (req, res, next) => {
  try {
    if (
      !mongoose.isValidObjectId(req.params.id) ||
      !mongoose.isValidObjectId(req.params.memberId)
    ) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thành viên trong dự án')
    }

    const project = await Project.findOne({ _id: req.params.id, archivedAt: null }).select(
      '_id projectName'
    )
    if (!project) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
    }

    // Lọc thêm projectId để không thể xóa thành viên của dự án khác bằng cách đổi :id trên URL
    const removed = await ProjectMember.findOneAndDelete({
      _id: req.params.memberId,
      projectId: project._id,
    })
    if (!removed) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thành viên trong dự án')
    }

    // Gỡ người này khỏi các thẻ / task trong bảng công việc của dự án
    await Card.updateMany({ projectId: project._id }, { $pull: { assignees: removed.userId } })
    await Card.updateMany(
      { projectId: project._id, 'tasks.assigneeId': removed.userId },
      { $set: { 'tasks.$[t].assigneeId': null } },
      { arrayFilters: [{ 't.assigneeId': removed.userId }] }
    )

    // Tra tên riêng (không populate) để vẫn giữ được userId nếu tài khoản không còn tồn tại
    const removedUser = await User.findById(removed.userId).select('displayName username').lean()
    const memberName = removedUser
      ? removedUser.displayName || removedUser.username
      : 'Tài khoản không còn tồn tại'

    // Dùng $push thay vì project.save(): không phải validate lại cả dự án
    // và không bị VersionError khi có người đang sửa dự án cùng lúc
    await Project.updateOne(
      { _id: project._id },
      {
        $push: {
          history: {
            updatedBy: req.user?.displayName || 'Hệ thống',
            summary: `Xóa thành viên ${memberName}`,
            changes: [{ detail: `Xóa ${memberName} khỏi dự án` }],
          },
        },
      }
    )

    await recordAuditLog({
      req,
      action: 'PROJECT_MEMBER_REMOVE',
      targetType: 'Project',
      targetId: project._id,
      targetName: project.projectName,
      summary: `Xóa thành viên "${memberName}" khỏi dự án "${project.projectName}"`,
      details: {
        projectId: project._id,
        memberId: removed._id,
        userId: removed.userId,
        role: removed.role,
      },
    })

    return respondWithProject(res, project._id)
  } catch (error) {
    next(error)
  }
}

const PROJECT_STATUSES = ['DRAFT', 'ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED']
const PROJECT_STATUS_LABEL = {
  DRAFT: 'Nháp',
  ACTIVE: 'Đang hoạt động',
  PAUSED: 'Tạm dừng',
  COMPLETED: 'Hoàn thành',
  CANCELLED: 'Đã hủy',
}
// Chuyển trạng thái hợp lệ. COMPLETED / CANCELLED chỉ được mở lại (về ACTIVE) bởi admin.
const STATUS_TRANSITIONS = {
  DRAFT: ['ACTIVE', 'CANCELLED'],
  ACTIVE: ['PAUSED', 'COMPLETED', 'CANCELLED'],
  PAUSED: ['ACTIVE', 'CANCELLED'],
  COMPLETED: ['ACTIVE'],
  CANCELLED: ['ACTIVE'],
}
const REASON_REQUIRED_STATUSES = ['PAUSED', 'CANCELLED']

// PATCH /projects/:id/status   body: { status, reason? }
// Quyền: ADMIN hoặc LEAD. Hiện chỉ ghi nhận trạng thái và lịch sử, chưa kéo theo hành vi nào khác
// (chưa khóa bảng, chưa ảnh hưởng gói dịch vụ / nhắc hạn).
// Hủy dự án: các gói đang chạy được báo hủy (chạy đến hết hạn rồi chuyển CANCELLED, không nhắc gia hạn).
// Mở lại dự án thì chỉ bỏ báo hủy của đúng những gói do việc hủy dự án tạo ra.
const PROJECT_CANCEL_ITEM_REASON = 'Dự án bị hủy'
const LIVE_ITEM_STATUSES = ['ACTIVE', 'EXPIRING_SOON']

const markItemsCancelledWithProject = (projectId, now) =>
  Project.updateOne(
    { _id: projectId },
    {
      $set: {
        'serviceItems.$[item].cancelAtEnd': true,
        'serviceItems.$[item].cancelRequestedAt': now,
        'serviceItems.$[item].cancelReason': PROJECT_CANCEL_ITEM_REASON,
      },
    },
    { arrayFilters: [{ 'item.status': { $in: LIVE_ITEM_STATUSES }, 'item.cancelAtEnd': { $ne: true } }] }
  )

const restoreItemsCancelledWithProject = (projectId) =>
  Project.updateOne(
    { _id: projectId },
    {
      $set: {
        'serviceItems.$[item].cancelAtEnd': false,
        'serviceItems.$[item].cancelRequestedAt': null,
        'serviceItems.$[item].cancelReason': '',
      },
    },
    {
      arrayFilters: [
        {
          'item.status': { $in: LIVE_ITEM_STATUSES },
          'item.cancelAtEnd': true,
          'item.cancelReason': PROJECT_CANCEL_ITEM_REASON,
        },
      ],
    }
  )

const updateProjectStatus = async (req, res, next) => {
  try {
    const nextStatus = req.body?.status
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : ''
    if (!PROJECT_STATUSES.includes(nextStatus)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái dự án không hợp lệ')
    }
    if (reason.length > 500) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Lý do tối đa 500 ký tự')
    }

    const current = await Project.findOne({
      _id: req.projectAccess.projectId,
      archivedAt: null,
    })
      .select('projectName status completedAt')
      .lean()
    if (!current) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')

    if (current.status === nextStatus) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Dự án đã ở trạng thái này')
    }
    if (!STATUS_TRANSITIONS[current.status]?.includes(nextStatus)) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        `Không thể chuyển từ "${PROJECT_STATUS_LABEL[current.status]}" sang "${PROJECT_STATUS_LABEL[nextStatus]}"`
      )
    }
    const isReopen = current.status === 'COMPLETED' || current.status === 'CANCELLED'
    if (isReopen && req.user.role !== 'admin') {
      return fail(
        res,
        StatusCodes.FORBIDDEN,
        'Chỉ quản trị viên được mở lại dự án đã hoàn thành hoặc đã hủy'
      )
    }
    if ((REASON_REQUIRED_STATUSES.includes(nextStatus) || isReopen) && !reason) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng nhập lý do')
    }

    const now = new Date()
    const completedAt =
      nextStatus === 'COMPLETED' ? now : current.status === 'COMPLETED' ? null : (current.completedAt ?? null)
    const fromLabel = PROJECT_STATUS_LABEL[current.status]
    const toLabel = PROJECT_STATUS_LABEL[nextStatus]

    // Điều kiện status: current.status chống ghi đè khi hai người đổi trạng thái cùng lúc
    const updated = await Project.findOneAndUpdate(
      { _id: current._id, status: current.status },
      {
        $set: { status: nextStatus, completedAt, autoPaused: false },
        $push: {
          statusHistory: {
            from: current.status,
            to: nextStatus,
            at: now,
            by: req.user._id,
            byName: req.user.displayName || '',
            reason,
          },
          history: {
            updatedBy: req.user?.displayName || 'Hệ thống',
            summary: 'Đổi trạng thái dự án',
            changes: [{ detail: `Trạng thái: ${fromLabel} → ${toLabel}`, reason }],
          },
        },
      },
      { new: true }
    ).select('status completedAt')
    if (!updated) {
      return fail(
        res,
        StatusCodes.CONFLICT,
        'Trạng thái dự án vừa được người khác thay đổi, vui lòng tải lại'
      )
    }

    if (nextStatus === 'CANCELLED') {
      await markItemsCancelledWithProject(current._id, now)
    } else if (current.status === 'CANCELLED') {
      await restoreItemsCancelledWithProject(current._id)
    }

    await recordAuditLog({
      req,
      action: 'PROJECT_STATUS_CHANGE',
      targetType: 'Project',
      targetId: current._id,
      targetName: current.projectName,
      summary: `Đổi trạng thái dự án "${current.projectName}": ${fromLabel} → ${toLabel}`,
      details: { from: current.status, to: nextStatus, reason },
    })

    return res.status(StatusCodes.OK).json({
      success: true,
      data: {
        projectId: String(current._id),
        status: updated.status,
        completedAt: updated.completedAt,
      },
    })
  } catch (error) {
    next(error)
  }
}

// PATCH /projects/:id/deadline   body: { deadline: 'YYYY-MM-DD' | ISO | null }
// Quyền: ADMIN hoặc LEAD. Hạn bàn giao dự kiến, dùng tính KPI "bàn giao đúng hạn" của PM.
const updateProjectDeadline = async (req, res, next) => {
  try {
    if (!Object.hasOwn(req.body || {}, 'deadline')) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Thiếu hạn bàn giao')
    }
    const parsed = parseDeadline(req.body.deadline)
    if (parsed.error) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Hạn bàn giao không hợp lệ')
    }
    const nextDeadline = parsed.value

    const current = await Project.findOne({
      _id: req.projectAccess.projectId,
      archivedAt: null,
    })
      .select('projectName deadline')
      .lean()
    if (!current) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')

    const dayText = (value) => (value ? formatVnDateKey(value, '-') : 'chưa đặt')
    if (dayText(current.deadline) === dayText(nextDeadline)) {
      return res.status(StatusCodes.OK).json({
        success: true,
        data: { projectId: String(current._id), deadline: current.deadline ?? null },
      })
    }

    await Project.updateOne(
      { _id: current._id },
      {
        $set: { deadline: nextDeadline },
        $push: {
          history: {
            updatedBy: req.user?.displayName || 'Hệ thống',
            summary: 'Cập nhật hạn bàn giao',
            changes: [
              { detail: `Hạn bàn giao: ${dayText(current.deadline)} → ${dayText(nextDeadline)}` },
            ],
          },
        },
      }
    )

    await recordAuditLog({
      req,
      action: 'PROJECT_DEADLINE_UPDATE',
      targetType: 'Project',
      targetId: current._id,
      targetName: current.projectName,
      summary: `Cập nhật hạn bàn giao dự án "${current.projectName}": ${dayText(current.deadline)} → ${dayText(nextDeadline)}`,
      details: { from: current.deadline ?? null, to: nextDeadline },
    })

    return res.status(StatusCodes.OK).json({
      success: true,
      data: { projectId: String(current._id), deadline: nextDeadline },
    })
  } catch (error) {
    next(error)
  }
}

export {
  updateProjectDeadline,
  updateProjectStatus,
  createProject,
  getProjects,
  getProjectById,
  updateProject,
  deleteProject,
  renewServiceItem,
  renewServiceItems,
  cancelServiceItem,
  undoCancelServiceItem,
  runReminderCheck,
  addProjectMember,
  removeProjectMember
}