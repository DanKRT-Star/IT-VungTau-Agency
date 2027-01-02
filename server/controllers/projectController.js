import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Project from '#models/Project.js'
import Customer from '#models/Customer.js'
import Service from '#models/Service.js'
import User from '#models/User.js'
import Invoice from '#models/Invoice.js'
import InvoiceAdjustment from '#models/InvoiceAdjustment.js'
import FinancialEvent from '#models/FinancialEvent.js'
import PaymentIntent from '#modules/payment/PaymentIntent.js'
import Board from '#models/Board.js'
import Workspace from '#models/Workspace.js'
import WorkspaceMember from '#models/WorkspaceMember.js'
import Ticket, { TERMINAL_TICKET_STATUSES } from '#modules/ticket/Ticket.js'
import { isAdminUser } from '#domain/financeRules.js'
import { voidUncollectedInvoices } from '#services/invoiceVoidService.js'
import { loadInvoiceBalances } from '#services/invoiceBalanceService.js'
import { reconcileLedgerLinesToTarget } from '#services/settlementLedgerService.js'
import { fail, ok, okMessage } from '#utils/response.js'
import { getProjectScope, roleFromScope, serializeProject } from '#domain/projectAccess.js'
import { lockInvoice } from '#domain/invoiceLock.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { buildDefaultBoard } from '#domain/board.js'
import {
  buildAddedItemsInvoiceData,
  buildInvoiceAdjustment,
  buildSaleInvoiceData,
  makeAdjustmentNumber,
  makeInvoiceNumber,
} from '#domain/invoice.js'
import {
  calculateProjectInvoiceGrossTotal,
  createInitialSaleEvent,
  createServiceSaleEvent,
} from '#domain/financials.js'
import {
  buildSupersededEventCopies,
  getActiveProjectEvents,
} from '#domain/ledger.js'
import { applyAutoStatus } from '#domain/projectAutoStatus.js'
import { calculateEndDate, resolveServiceItemEndDate } from '#domain/serviceDates.js'
import { formatVND, unitLabel } from '#utils/format.js'
import { parseDeadline } from '#utils/time.js'
import { toIdString } from '#utils/ids.js'
import {
  PROJECT_FIELDS,
  SERVICE_ITEM_FIELDS,
  SYSTEM_ITEM_FIELDS,
  describeProjectChanges,
  getDeleteProjectBlockReason,
  getProjectMembersList,
  loadActiveLedgerByProject,
  pick,
  populateProject,
  respondWithProject,
  validateServiceAndVendorRefs,
  valuesMatch,
  withFinancials,
  attachRenewalPricing,
  resolveCatalogItems,
} from '#services/projectService.js'
import { UNCOLLECTED_STATUSES } from '#services/invoiceVoidService.js'
import { getLinkedWorkspace } from '#services/workspaceService.js'
import { SYSTEM_ACTOR_NAME } from '#utils/constants.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { getFinancialEditBlock } from '#domain/financeRules.js'
import { parseBulkIds, partitionObjectIds, respondBulkDelete } from '#utils/bulkDelete.js'
import {
  buildPaginationMeta,
  buildSearchRegex,
  getAsString,
  parsePagination,
  readSearchQuery,
} from '#utils/pagination.js'
import { hasPermission } from '#domain/permissions.js'
import { getCustomerScope } from '#domain/customerAccess.js'
import { consumeTicketAtomically, validateTicketForExecution } from '#modules/ticket/ticketGuard.js'

const normalizeWorkspaceName = (value) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 100) : ''

const MAX_MONEY_VND = 100_000_000_000
const validateProjectMoneyFields = (data) => {
  for (const [field, label] of [
    ['websiteDevFee', 'Phí làm web'],
    ['websiteDevCost', 'Chi phí làm web'],
    ['discount', 'Giảm giá'],
  ]) {
    if (!Object.hasOwn(data, field)) continue
    const val = data[field]
    if (
      typeof val !== 'number' &&
      (typeof val !== 'string' || val.trim() === '')
    ) {
      return `${label} phải là số nguyên không âm hợp lệ`
    }
    const num = Number(val)
    if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0 || num > MAX_MONEY_VND) {
      return `${label} phải là số nguyên từ 0 đến ${formatVND(MAX_MONEY_VND)}`
    }
    data[field] = num
  }
  return null
}

// Đổi Kĩ thuật phụ trách dự án thì đồng bộ lead của workspace đang liên kết (nếu có):
// PM cũ về MEMBER, PM mới lên LEAD. Xóa hàm này nếu muốn lead workspace hoàn toàn độc lập.
const syncLinkedWorkspaceLead = async (projectId, { previousLeadId, nextLeadId }, actorId, session) => {
  const workspace = await Workspace.findOne({ projectId, archivedAt: null }).select('_id').session(session).lean()
  if (!workspace) return
  if (previousLeadId) {
    await WorkspaceMember.updateOne(
      { workspaceId: workspace._id, userId: previousLeadId, role: 'LEAD' },
      { $set: { role: 'MEMBER' } },
      { session }
    )
  }
  if (nextLeadId) {
    await WorkspaceMember.updateOne(
      { workspaceId: workspace._id, userId: nextLeadId },
      { $set: { role: 'LEAD' }, $setOnInsert: { addedBy: actorId ?? null } },
      { upsert: true, session }
    )
  }
}

const createProject = asyncHandler(async (req, res) => {
  const { serviceItems = [] } = req.body
  if (!Array.isArray(serviceItems)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Danh sách gói dịch vụ không hợp lệ')
  }
  const base = pick(req.body, PROJECT_FIELDS)
  const moneyError = validateProjectMoneyFields(base)
  if (moneyError) {
    return fail(res, StatusCodes.BAD_REQUEST, moneyError)
  }
  if (Object.hasOwn(base, 'deadline')) {
    const parsed = parseDeadline(base.deadline)
    if (parsed.error) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Hạn bàn giao không hợp lệ')
    }
    base.deadline = parsed.value
  }
  // Chỉ được tạo dự án cho khách hàng nằm trong phạm vi của mình (hoặc có customer.view_all)
  const customer = mongoose.isValidObjectId(base.customerId)
    ? await Customer.findOne({ _id: base.customerId, ...getCustomerScope(req.user) })
    : null
  if (!customer) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng')
  }

  // Người có quyền chọn Lead (admin) thì chọn một người đang hoạt động (hoặc để trống);
  // còn lại, ai có thể làm Lead thì tự làm lead dự án mình tạo
  const leadId =
    hasPermission(req.user, 'project.assign_lead') && req.body.leadId
      ? req.body.leadId
      : hasPermission(req.user, 'project.lead')
        ? req.user._id
        : null
  if (
    leadId &&
    (!mongoose.isValidObjectId(leadId) ||
      !(await User.exists({ _id: leadId, permissions: 'project.lead', isActive: true })))
  ) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      'Người phụ trách phải đang hoạt động và có quyền làm Lead'
    )
  }

  // Giá, nhà cung cấp và kỳ tính lấy từ danh mục, không nhận từ client
  const catalog = await resolveCatalogItems(
    serviceItems.map((rawItem) => pick(rawItem, SERVICE_ITEM_FIELDS))
  )
  if (catalog.error) {
    return fail(res, StatusCodes.BAD_REQUEST, catalog.error)
  }
  const normalizedItems = []
  for (const item of catalog.items) {
    const start = item.startDate ? new Date(item.startDate) : new Date()
    if (Number.isNaN(start.getTime())) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Ngày bắt đầu gói dịch vụ không hợp lệ')
    }
    const end = calculateEndDate(start, item.duration, item.durationUnit)
    normalizedItems.push({
      ...item,
      isInitial: true,
      startDate: start,
      endDate: end,
      // Gói chỉ bắt đầu chạy kỳ và ghi nhận doanh thu khi hóa đơn ban đầu được thanh toán
      status: 'PENDING_PAYMENT',
      reminder30SentAt: null,
    })
  }

  const refError = await validateServiceAndVendorRefs(normalizedItems)
  if (refError) {
    return fail(res, StatusCodes.BAD_REQUEST, refError)
  }

  const discount = Number(base.discount ?? 0)
  const invoiceGrossTotal = calculateProjectInvoiceGrossTotal({
    websiteDevFee: base.websiteDevFee ?? 0,
    serviceItems: normalizedItems,
  })
  if (discount > invoiceGrossTotal) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Giảm giá không được lớn hơn tổng hóa đơn')
  }

  const validatedTicket = await validateTicketForExecution({
    ticketId: req.body.ticketId,
    expectedType: 'PROJECT_CREATE',
    customerId: customer._id,
    actorUser: req.user,
    overrideTicket: req.body.overrideTicket === true,
    overrideReason: req.body.overrideReason,
    operation: {
      websiteDevFee: Number(base.websiteDevFee ?? 0),
      discount,
      items: normalizedItems.map((item) => ({
        packageId: item.packageId,
        packageName: item.packageName,
        duration: Number(item.duration),
      })),
    },
  })
  const ticketOverride = validatedTicket?.$locals?.ticketOverride ?? null

  // Dự án mới ở trạng thái nháp, chỉ chuyển ACTIVE khi xác nhận đã thu tiền hóa đơn
  base.status = 'DRAFT'

  // FE hỏi người dùng có muốn tạo workspace liên kết không; mặc định là không
  const wantWorkspace = req.body.createWorkspace === true
  const workspaceName = normalizeWorkspaceName(req.body.workspaceName)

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
  const invoice = new Invoice(buildSaleInvoiceData(project, customer, soldAt))
  invoice.invoiceNumber = makeInvoiceNumber(invoice._id, soldAt)
  invoice.paymentStatus = 'DRAFT'
  let workspaceId = null
  await mongoose.connection.transaction(async (session) => {
    await project.save({ session })
    await invoice.save({ session })
    if (validatedTicket) {
      await consumeTicketAtomically({
        ticketId: validatedTicket._id,
        expectedType: 'PROJECT_CREATE',
        customerId: customer._id,
        usedForType: 'Project',
        usedForId: project._id,
        setProjectId: project._id,
        actorUser: req.user,
        summary: `Đã tạo dự án "${project.projectName}" từ ticket này.`,
        override: ticketOverride,
        session,
        now: soldAt,
      })
    }
    if (wantWorkspace) {
      // Workspace liên kết: Kĩ thuật phụ trách dự án làm lead, kèm bảng mặc định
      const [workspace] = await Workspace.create(
        [
          {
            name: workspaceName || String(project.projectName).slice(0, 100),
            projectId: project._id,
            createdBy: req.user?._id ?? null,
          },
        ],
        { session }
      )
      workspaceId = workspace._id
      if (leadId) {
        await WorkspaceMember.create(
          [
            {
              workspaceId,
              userId: leadId,
              role: 'LEAD',
              addedBy: req.user?._id ?? null,
            },
          ],
          { session }
        )
      }
      await Board.create([buildDefaultBoard(workspaceId, req.user?._id)], { session })
    }
    await recordAuditLog({
      session,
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
        workspaceId,
        ticketId: validatedTicket?._id ?? null,
        ticketNumber: validatedTicket?.ticketNumber ?? null,
        ...(ticketOverride ? { ticketOverride } : {}),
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
  })

  return respondWithProject(res, project._id, StatusCodes.CREATED)
})

const PROJECT_STATUSES = ['DRAFT', 'ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED']

const getProjects = asyncHandler(async (req, res) => {
  const paging = parsePagination(req.query, { defaultPageSize: 20 })
  if (paging.error) return fail(res, StatusCodes.BAD_REQUEST, paging.error)

  const search = readSearchQuery(req.query.q)
  if (search.error) return fail(res, StatusCodes.BAD_REQUEST, search.error)

  const { filter: scopeFilter } = await getProjectScope(req.user)
  const conditions = [{ archivedAt: null }]
  if (Object.keys(scopeFilter).length > 0) conditions.push(scopeFilter)

  const status = getAsString(req.query.status)
  if (status && status !== 'all') {
    if (!PROJECT_STATUSES.includes(status)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái dự án không hợp lệ')
    }
    conditions.push({ status })
  }

  const customerId = getAsString(req.query.customerId)
  if (customerId) {
    if (!mongoose.isValidObjectId(customerId)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Mã khách hàng không hợp lệ')
    }
    conditions.push({ customerId })
  }

  const regex = buildSearchRegex(search.value)
  if (regex) {
    const [matchingCustomers, matchingServices] = await Promise.all([
      Customer.find({ fullName: regex }).select('_id').lean(),
      Service.find({ name: regex }).select('_id').lean(),
    ])
    const orConditions = [{ projectName: regex }, { 'serviceItems.packageName': regex }]
    if (matchingCustomers.length > 0) {
      orConditions.push({ customerId: { $in: matchingCustomers.map((c) => c._id) } })
    }
    if (matchingServices.length > 0) {
      orConditions.push({ 'serviceItems.serviceId': { $in: matchingServices.map((s) => s._id) } })
    }
    conditions.push({ $or: orConditions })
  }

  const finalFilter = conditions.length > 1 ? { $and: conditions } : conditions[0]
  const listQuery = populateProject(
    Project.find(finalFilter).select('-financialEvents -history -statusHistory')
  ).sort({ createdAt: -1, _id: -1 })
  if (!paging.all) listQuery.skip(paging.skip).limit(paging.pageSize)

  const [projects, total] = await Promise.all([listQuery, Project.countDocuments(finalFilter)])

  const ledgerByProject = await loadActiveLedgerByProject(projects.map((p) => p._id))
  const plainProjects = projects.map((p) => withFinancials(p, ledgerByProject.get(String(p._id))))
  await attachRenewalPricing(plainProjects)
  const data = plainProjects.map((plain, index) =>
    serializeProject(plain, roleFromScope(req.user, projects[index]))
  )

  return res.status(StatusCodes.OK).json({
    success: true,
    data,
    pagination: buildPaginationMeta(paging, total),
  })
})

const getProjectById = asyncHandler(async (req, res) => {
  const project = await populateProject(Project.findOne({ _id: req.params.id, archivedAt: null }))
  if (!project) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
  }
  // Dự án không còn thành viên riêng: `members` là thành viên của workspace đang liên kết (rỗng nếu chưa có)
  const [members, workspace, activeEvents] = await Promise.all([
    getProjectMembersList(project._id),
    getLinkedWorkspace(project._id),
    getActiveProjectEvents(project._id),
  ])
  const [plainProject] = await attachRenewalPricing([withFinancials(project, activeEvents)])
  const serialized = serializeProject(plainProject, req.projectAccess.role)

  return ok(res, {
    ...serialized,
    members,
    workspace: workspace ? { _id: workspace._id, name: workspace.name } : null,
  })
})

const hasServiceItemsChanged = (beforeItems = [], afterItems = []) => {
  if (beforeItems.length !== afterItems.length) return true
  const fields = [
    '_id',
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
  return beforeItems.some((before, index) => {
    const after = afterItems[index]
    return fields.some((field) => !valuesMatch(before[field], after[field]))
  })
}

// Thông tin gốc của gói bị khóa khi gói đã được gia hạn (ngày hết hạn tự tính từ chúng)
const RENEWED_ITEM_ID_FIELDS = ['serviceId', 'vendorId', 'packageId']
const RENEWED_ITEM_LOCKED_FIELDS = [
  ...RENEWED_ITEM_ID_FIELDS,
  'packageName',
  'duration',
  'durationUnit',
  'costPrice',
  'sellingPrice',
  'vatRate',
  'startDate',
]

const updateProject = asyncHandler(async (req, res) => {
  const current = await Project.findOne({ _id: req.params.id, archivedAt: null })
  if (!current) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
  }

  const previousFinancialState = {
    websiteDevFee: current.websiteDevFee,
    websiteDevCost: current.websiteDevCost,
    discount: current.discount,
    serviceItems: current.serviceItems.map((item) => item.toObject()),
  }
  const payload = pick(req.body, PROJECT_FIELDS)
  const moneyError = validateProjectMoneyFields(payload)
  if (moneyError) {
    return fail(res, StatusCodes.BAD_REQUEST, moneyError)
  }
  let shouldUpdateServiceItems = Array.isArray(req.body.serviceItems)
  if (shouldUpdateServiceItems) {
    if (current.status !== 'DRAFT') {
      const incomingItems = req.body.serviceItems
      const existingItems = current.serviceItems
      const idFields = ['serviceId', 'vendorId', 'packageId']
      const valueFields = [
        'packageName',
        'duration',
        'durationUnit',
        'costPrice',
        'sellingPrice',
        'vatRate',
        'startDate',
        'endDate',
      ]
      const incomingIds = incomingItems.map((raw) => (raw?._id ? String(raw._id) : ''))
      const matchesExisting =
        incomingItems.length === existingItems.length &&
        new Set(incomingIds).size === incomingIds.length &&
        incomingItems.every((raw) => {
          if (!raw?._id) return false
          const existing = existingItems.id(raw._id)
          if (!existing) return false
          if (idFields.some((field) => raw[field] !== undefined && toIdString(existing[field]) !== toIdString(raw[field]))) {
            return false
          }
          return valueFields.every((field) => raw[field] === undefined || valuesMatch(existing[field], raw[field]))
        })
      if (!matchesExisting) {
        return fail(
          res,
          StatusCodes.BAD_REQUEST,
          'Dự án không còn ở trạng thái nháp; không thể thêm, bỏ hoặc sửa gói dịch vụ qua API cập nhật dự án. Vui lòng tạo ticket dịch vụ.'
        )
      }
      shouldUpdateServiceItems = false
    } else {
      const existingIds = new Set(current.serviceItems.map((item) => String(item._id)))
      const ids = req.body.serviceItems.map((item) => (item?._id ? String(item._id) : ''))
      if (ids.some((id) => !existingIds.has(id)) || new Set(ids).size !== ids.length) {
        return fail(res, StatusCodes.BAD_REQUEST, 'Không thêm gói qua API sửa dự án; vui lòng dùng chức năng thêm gói')
      }
    }
  }
  if (Object.hasOwn(payload, 'deadline')) {
    const parsed = parseDeadline(payload.deadline)
    if (parsed.error) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Hạn bàn giao không hợp lệ')
    }
    payload.deadline = parsed.value
  }

  // ĐỔI KHÁCH HÀNG: kiểm tra khách mới, lấy đủ thông tin để cập nhật hóa đơn và sổ cái
  let customerChange = null
  let nextCustomer = null
  if (Object.hasOwn(payload, 'customerId')) {
    if (!mongoose.isValidObjectId(payload.customerId)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng')
    }
    // Đổi sang khách hàng khác: khách mới phải nằm trong phạm vi của người sửa.
    // Giữ nguyên khách hàng hiện tại thì không cần (Lead vẫn sửa được dự án của khách mình không phụ trách).
    const isChangingCustomer = String(payload.customerId) !== String(current.customerId)
    nextCustomer = await Customer.findOne({
      _id: payload.customerId,
      ...(isChangingCustomer ? getCustomerScope(req.user) : {}),
    }).lean()
    if (!nextCustomer) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng')
    }
    if (isChangingCustomer) {
      const hasOpenTicket = await Ticket.exists({
        projectId: current._id,
        status: { $nin: TERMINAL_TICKET_STATUSES },
      })
      if (hasOpenTicket) {
        return fail(
          res,
          StatusCodes.CONFLICT,
          'Dự án đang có ticket chưa hoàn tất. Vui lòng xử lý hoặc hủy các ticket đó trước khi đổi khách hàng.'
        )
      }
      const prevCustomer = await Customer.findById(current.customerId).select('fullName').lean()
      customerChange = {
        detail: `Khách hàng: ${prevCustomer?.fullName ?? '-'} → ${nextCustomer.fullName}`,
      }
    }
  }

  const reason = typeof req.body.defaultReason === 'string' ? req.body.defaultReason.trim() : ''
  const now = new Date()

  // Dự án không còn ở trạng thái DRAFT: chỉ Admin kèm lý do bắt buộc mới được điều chỉnh phí làm web, giá vốn hoặc giảm giá
  if (current.status !== 'DRAFT') {
    const lockedMoneyChanged = ['websiteDevFee', 'websiteDevCost', 'discount'].some(
      (field) => Object.hasOwn(payload, field) && !valuesMatch(payload[field], current[field])
    )
    if (lockedMoneyChanged) {
      if (!isAdminUser(req.user)) {
        return fail(
          res,
          StatusCodes.FORBIDDEN,
          'Dự án không còn ở trạng thái nháp; chỉ quản trị viên được điều chỉnh phí làm web, giá vốn hoặc giảm giá.'
        )
      }
      if (!reason) {
        return fail(
          res,
          StatusCodes.BAD_REQUEST,
          'Vui lòng nhập lý do khi điều chỉnh phí làm web, giá vốn hoặc giảm giá trên dự án đã kích hoạt.'
        )
      }
    }
  }

  if (shouldUpdateServiceItems) {
    const incomingIds = new Set(
      req.body.serviceItems.map((item) => (item?._id ? String(item._id) : null)).filter(Boolean)
    )
    const removedRenewed = current.serviceItems.find(
      (item) => !incomingIds.has(String(item._id)) && (item.renewals?.length || 0) > 0
    )
    if (removedRenewed) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        `Không thể xóa gói "${removedRenewed.packageName}" vì đã có lịch sử gia hạn`
      )
    }

    // Gói đã có lịch sử gia hạn thì thông tin gói bị khóa: muốn sửa phải xóa các lần gia hạn trước
    // (DELETE /projects/:id/items/:itemId/renewals/:renewalId), để hạn, giá và hóa đơn không bị lệch nhau.
    const lockedItem = current.serviceItems.find((existing) => {
      if ((existing.renewals?.length || 0) === 0) return false
      const raw = req.body.serviceItems.find(
        (r) => r?._id && String(r._id) === String(existing._id)
      )
      if (!raw) return false
      return RENEWED_ITEM_LOCKED_FIELDS.some((field) => {
        if (raw[field] === undefined) return false
        return RENEWED_ITEM_ID_FIELDS.includes(field)
          ? toIdString(existing[field]) !== toIdString(raw[field])
          : !valuesMatch(existing[field], raw[field])
      })
    })
    if (lockedItem) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        `Gói "${lockedItem.packageName}" đã có lịch sử gia hạn, không thể sửa thông tin gói. Hãy xóa các lần gia hạn của gói trước.`
      )
    }

    // Gói mới / đổi gói lấy giá từ danh mục; gói giữ nguyên thì giữ giá đã lưu
    const catalog = await resolveCatalogItems(
      req.body.serviceItems.map((rawItem) => pick(rawItem, [...SERVICE_ITEM_FIELDS, '_id'])),
      { existingItems: current.serviceItems }
    )
    if (catalog.error) {
      return fail(res, StatusCodes.BAD_REQUEST, catalog.error)
    }

    payload.serviceItems = req.body.serviceItems.map((rawItem, index) => {
      const item = catalog.items[index]
      const existing = item._id ? current.serviceItems.id(item._id) : null
      const kept = existing ? pick(existing.toObject(), SYSTEM_ITEM_FIELDS) : { status: 'ACTIVE' }

      const start =
        rawItem.startDate !== undefined
          ? new Date(rawItem.startDate)
          : existing?.startDate
            ? new Date(existing.startDate)
            : new Date()

      const duration = item.duration ?? existing?.duration
      const durationUnit = item.durationUnit ?? existing?.durationUnit

      // Giữ phần đã gia hạn: ngày hết hạn đang lưu đã gồm các lần gia hạn nên không tính lại từ kỳ gốc
      const end = resolveServiceItemEndDate({
        existing,
        start,
        duration,
        durationUnit,
      })

      if (kept.status === 'EXPIRED' && end > now) {
        kept.status = 'ACTIVE'
      }

      return { isInitial: true, ...item, ...kept, startDate: start, endDate: end }
    })

    const invalidDates = payload.serviceItems.some(
      (item) =>
        Number.isNaN(new Date(item.startDate).getTime()) ||
        Number.isNaN(new Date(item.endDate).getTime()) ||
        new Date(item.endDate) <= new Date(item.startDate)
    )
    if (invalidDates) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        'Ngày bắt đầu / kết thúc của gói không hợp lệ (ngày kết thúc phải sau ngày bắt đầu)'
      )
    }

    const refError = await validateServiceAndVendorRefs(payload.serviceItems)
    if (refError) {
      return fail(res, StatusCodes.BAD_REQUEST, refError)
    }
  }

  let leadChange = null
  if (Object.hasOwn(req.body, 'leadId') && hasPermission(req.user, 'project.assign_lead')) {
    const nextLeadId = req.body.leadId || null
    if (
      nextLeadId &&
      (!mongoose.isValidObjectId(nextLeadId) ||
        !(await User.exists({ _id: nextLeadId, permissions: 'project.lead', isActive: true })))
    ) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        'Người phụ trách phải đang hoạt động và có quyền làm Lead'
      )
    }
    if (String(nextLeadId ?? '') !== String(current.leadId ?? '')) {
      const ids = [current.leadId, nextLeadId].filter(Boolean)
      const users = await User.find({ _id: { $in: ids } })
        .select('displayName username')
        .lean()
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
      // Dự án hoàn thành từ trước khi có completedLeadId: giữ công cho PM cũ
      if (current.completedAt && !current.completedLeadId) {
        current.completedLeadId = current.leadId
      }
    }
  }

  const changes = describeProjectChanges(current, payload)
  if (customerChange) changes.push({ detail: customerChange.detail })
  if (leadChange) changes.push({ detail: leadChange.detail })

  // Gói bị bỏ khỏi dự án (nhập nhầm): sự kiện churn của gói cũng phải hủy theo, nếu không tỷ lệ churn bị cao hơn thực tế
  const removedItemIds = new Set(
    Array.isArray(payload.serviceItems)
      ? current.serviceItems
          .filter(
            (existing) =>
              !payload.serviceItems.some(
                (next) => next._id && String(next._id) === String(existing._id)
              )
          )
          .map((existing) => String(existing._id))
      : []
  )

  const previousProjectStatus = current.status
  current.set(payload)
  const autoTransition = applyAutoStatus(current, now)

  const financialValuesChanged =
    Number(previousFinancialState.websiteDevFee || 0) !== Number(current.websiteDevFee || 0) ||
    Number(previousFinancialState.websiteDevCost || 0) !== Number(current.websiteDevCost || 0) ||
    Number(previousFinancialState.discount || 0) !== Number(current.discount || 0) ||
    hasServiceItemsChanged(previousFinancialState.serviceItems, current.serviceItems)

  const termChanged = current.serviceItems.some((item) => {
    const old = previousFinancialState.serviceItems.find((o) => String(o._id) === String(item._id))
    return (
      old &&
      (!valuesMatch(old.startDate, item.startDate) ||
        Number(old.duration) !== Number(item.duration))
    )
  })
  if (termChanged && !reason) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Đổi ngày bắt đầu / thời lượng gói phải nhập lý do')
  }

  const projectInvoices = await Invoice.find({ projectId: current._id })
    .select('paymentStatus')
    .lean()
  const adjustedInvoiceIds = new Set(
    (await InvoiceAdjustment.distinct('invoiceId', { projectId: current._id })).map(String)
  )
  const previousIds = new Set(previousFinancialState.serviceItems.map((o) => String(o._id)))
  const block = getFinancialEditBlock({
    user: req.user,
    events: await getActiveProjectEvents(current._id),
    invoices: projectInvoices,
    adjustedInvoiceIds,
    removedItemIds,
    addsItems: current.serviceItems.some((item) => !previousIds.has(String(item._id))),
    customerChanged: Boolean(customerChange),
    financialChanged: financialValuesChanged,
    now,
  })
  if (block) return fail(res, block.status, block.message)

  // Kiểm tra giảm giá không vượt tổng hóa đơn (tính trên gói thuộc hóa đơn gốc nếu đã có gói thêm sau)
  const preCheckEvents = await getActiveProjectEvents(current._id)
  const preAddedIds = new Set(
    preCheckEvents
      .filter((ev) => ev.eventType === 'SALE' && !ev.isInitial)
      .map((ev) => String(ev.serviceItemId || ev.lines?.[0]?.serviceItemId || ''))
      .filter(Boolean)
  )
  const preInitialItems = current.serviceItems.filter(
    (item) => item.isInitial !== false && !preAddedIds.has(String(item._id))
  )
  const initialGrossTotal = calculateProjectInvoiceGrossTotal({
    websiteDevFee: current.websiteDevFee,
    serviceItems: preInitialItems,
  })
  if (Number(current.discount || 0) > initialGrossTotal) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Giảm giá không được lớn hơn tổng hóa đơn gốc')
  }

  const customer = nextCustomer || (await Customer.findById(current.customerId).lean())
  if (!customer) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng của dự án')
  }

  let adjustmentsCreated = []
  if (changes.length > 0) {
    current.history.push({
      updatedBy: req.user?.displayName || SYSTEM_ACTOR_NAME,
      summary: 'Cập nhật dự án',
      changes: changes.map((change) => ({ ...change, reason })),
    })

    await mongoose.connection.transaction(async (session) => {
      const activeEvents = await getActiveProjectEvents(current._id, session)
      const initialSaleEvent = activeEvents.find((ev) => ev.eventType === 'SALE' && ev.isInitial)
      const addedSaleEvents = activeEvents.filter((ev) => ev.eventType === 'SALE' && !ev.isInitial)
      const addedItemIds = new Set(
        addedSaleEvents
          .map((ev) => String(ev.serviceItemId || ev.lines?.[0]?.serviceItemId || ''))
          .filter(Boolean)
      )
      const initialItems = current.serviceItems.filter(
        (item) => item.isInitial !== false && !addedItemIds.has(String(item._id))
      )

      // Legacy non-empty adjustments (không phải hủy hóa đơn hay đối soát settlement) có thể đã được phản ánh
      // trong snapshot dự án -> không tự ghi đè SALE để tránh tính trùng.
      if (
        financialValuesChanged &&
        activeEvents.some(
          (ev) =>
            ev.eventType === 'ADJUSTMENT' &&
            !ev.voidsInvoiceId &&
            !ev.settlementId &&
            ev.lines?.length
        )
      ) {
        const error = new Error('Dự án có bút toán điều chỉnh tài chính cần đối soát trước khi sửa giá trị')
        error.status = StatusCodes.CONFLICT
        throw error
      }

      // Gói được tính lại hạn và còn hiệu lực: CHURN của kỳ cũ không còn đúng
      const revivedPeriods = new Set(
        current.serviceItems
          .filter((item) => item.endDate > now)
          .flatMap((item) => {
            const old = previousFinancialState.serviceItems.find(
              (o) => String(o._id) === String(item._id)
            )
            return old && !valuesMatch(old.endDate, item.endDate)
              ? [`${item._id}|${new Date(old.endDate).getTime()}`]
              : []
          })
      )
      const isStaleChurn = (doc) =>
        doc.eventType === 'CHURN' &&
        (removedItemIds.has(String(doc.serviceItemId)) ||
          revivedPeriods.has(`${doc.serviceItemId}|${new Date(doc.previousEndDate).getTime()}`))

      // Gom các gói thêm mới theo invoiceId
      const addedInvoiceItemsMap = new Map()
      const addedEventsByInvoice = new Map()
      for (const ev of addedSaleEvents) {
        if (!ev.invoiceId) continue
        const invKey = String(ev.invoiceId)
        if (!addedInvoiceItemsMap.has(invKey)) addedInvoiceItemsMap.set(invKey, [])
        if (!addedEventsByInvoice.has(invKey)) addedEventsByInvoice.set(invKey, [])
        addedEventsByInvoice.get(invKey).push(ev)
        const itemId = String(ev.serviceItemId || ev.lines?.[0]?.serviceItemId || '')
        const item = itemId ? current.serviceItems.id(itemId) : null
        if (item) addedInvoiceItemsMap.get(invKey).push(item)
      }

      await current.save({ session })
      if (leadChange) await syncLinkedWorkspaceLead(current._id, leadChange, req.user._id, session)

      const invoiceIds = await Invoice.find({ projectId: current._id })
        .sort({ _id: 1 })
        .select('_id')
        .session(session)
        .lean()
      const invoices = []
      for (const { _id } of invoiceIds) {
        const invoice = await lockInvoice(_id, session, { projectId: current._id })
        if (!invoice) throw new Error('Hóa đơn dự án đã thay đổi, vui lòng tải lại')
        invoices.push(invoice)
      }
      const adjustmentDocs = []
      const zeroBalanceReconciles = []

      // Mốc so sánh của hóa đơn đã thanh toán = phiếu điều chỉnh gần nhất (nếu có), không phải hóa đơn gốc,
      // để các lần sửa liên tiếp không bị cộng dồn chênh lệch.
      const latestAdjustmentByInvoice = new Map()
      if (invoices.length > 0) {
        const previous = await InvoiceAdjustment.find({
          invoiceId: { $in: invoices.map((i) => i._id) },
        })
          .sort({ issuedAt: -1, _id: -1 })
          .session(session)
          .lean()
        for (const adj of previous) {
          const key = String(adj.invoiceId)
          if (!latestAdjustmentByInvoice.has(key)) latestAdjustmentByInvoice.set(key, adj)
        }
      }

      const overridesById = new Map()
      // Cập nhật giá vốn thuần (khi tiền thu từ khách không đổi) để lợi nhuận luôn chính xác
      const applyCostOnlyOverride = (event, targetLines) => {
        const costByLineId = new Map(
          (targetLines || []).map((line) => [String(line.lineId), Number(line.cost || 0)])
        )
        let changed = false
        const nextLines = (event.lines || []).map((line) => {
          const key = String(line.lineId)
          if (!costByLineId.has(key)) return line
          const nextCost = costByLineId.get(key)
          if (Math.abs(nextCost - Number(line.cost || 0)) <= 1e-6) return line
          changed = true
          return { ...line, cost: nextCost }
        })
        if (changed) overridesById.set(String(event._id), { lines: nextLines })
      }

      const initialLedgerLines =
        financialValuesChanged && initialSaleEvent
          ? createInitialSaleEvent(
              { ...current.toObject(), serviceItems: initialItems },
              initialSaleEvent.occurredAt
            ).lines
          : null

      // Dựng lại các sự kiện SALE thêm gói cũ không gắn invoiceId (tương thích dữ liệu legacy)
      if (financialValuesChanged) {
        for (const ev of addedSaleEvents) {
          if (ev.invoiceId) continue
          const itemId = String(ev.serviceItemId || ev.lines?.[0]?.serviceItemId || '')
          const item = itemId ? current.serviceItems.id(itemId) : null
          if (item) {
            const rebuiltAdded = createServiceSaleEvent(item, current.customerId, ev.occurredAt)
            overridesById.set(String(ev._id), { lines: rebuiltAdded.lines })
          } else {
            overridesById.set(String(ev._id), { lines: [] })
          }
        }
      }

      for (const invoice of invoices) {
        // Không bao giờ sửa đè hóa đơn đã hủy / hủy vĩnh viễn (tránh kích hoạt miễn phí hoặc lệch lịch sử/phạm vi xem)
        if (invoice.paymentStatus === 'VOID' || invoice.voidedPermanently) {
          continue
        }

        const invKey = String(invoice._id)
        const isInitialSaleInvoice =
          (initialSaleEvent?.invoiceId && invKey === String(initialSaleEvent.invoiceId)) ||
          ((!initialSaleEvent || !initialSaleEvent.invoiceId) &&
            invoice.sourceType === 'SALE' &&
            !invoice.pendingAction &&
            !addedInvoiceItemsMap.has(invKey))
        const isAddedItemsInvoice = !isInitialSaleInvoice && addedInvoiceItemsMap.has(invKey)

        // Dựng lại nội dung hóa đơn và snapshot dòng sổ cái tương ứng
        let rebuilt = null
        let rebuiltLedgerLines = null
        if (financialValuesChanged) {
          if (isInitialSaleInvoice) {
            rebuilt = buildSaleInvoiceData(
              { ...current.toObject(), serviceItems: initialItems },
              customer,
              invoice.issuedAt
            )
            rebuiltLedgerLines = initialLedgerLines
          } else if (isAddedItemsInvoice) {
            const keptItems = addedInvoiceItemsMap.get(invKey)
            rebuilt =
              keptItems.length > 0
                ? buildAddedItemsInvoiceData(current, customer, keptItems, invoice.issuedAt)
                : { items: [], subtotal: 0, discountAmount: 0, vatAmount: 0, total: 0 }
            rebuiltLedgerLines = keptItems.flatMap(
              (item) => createServiceSaleEvent(item, current.customerId, now).lines
            )
          }
        }

        // Hóa đơn ĐÃ THANH TOÁN (hoặc đã có phiếu điều chỉnh): giữ nguyên hóa đơn và doanh thu thực thu,
        // chỉ lập phiếu điều chỉnh kèm snapshot sổ cái; doanh thu chỉ cập nhật khi thu thêm / hoàn tiền (InvoiceSettlement).
        if (invoice.paymentStatus === 'PAID' || latestAdjustmentByInvoice.has(invKey)) {
          const last = latestAdjustmentByInvoice.get(invKey)
          const baseline = last ? { ...last.after, items: last.afterItems } : invoice
          const adjustment = buildInvoiceAdjustment(baseline, rebuilt)
          if (adjustment) {
            const _id = new mongoose.Types.ObjectId()
            adjustmentDocs.push({
              _id,
              adjustmentNumber: makeAdjustmentNumber(_id, now),
              invoiceId: invoice._id,
              invoiceNumber: invoice.invoiceNumber,
              projectId: current._id,
              projectName: current.projectName,
              leadId: invoice.leadId ?? null,
              customerId: invoice.customerId,
              issuedAt: now,
              reason: reason.slice(0, 500),
              createdBy: req.user?._id ?? null,
              ...adjustment,
              hasLedgerSnapshot: rebuiltLedgerLines !== null,
              afterLedgerLines: rebuiltLedgerLines ?? [],
            })
          } else if (financialValuesChanged && rebuiltLedgerLines) {
            // Không phát sinh chênh lệch thu/chi với khách (VD: chỉ sửa giá vốn trên hóa đơn đã/chưa điều chỉnh)
            // -> cập nhật giá vốn trên sổ cái để lợi nhuận luôn chính xác
            if (last) {
              zeroBalanceReconciles.push({ invoice, targetLines: rebuiltLedgerLines })
            } else if (isInitialSaleInvoice && initialSaleEvent) {
              applyCostOnlyOverride(initialSaleEvent, rebuiltLedgerLines)
            } else if (isAddedItemsInvoice) {
              for (const ev of addedEventsByInvoice.get(invKey) || []) {
                applyCostOnlyOverride(ev, rebuiltLedgerLines)
              }
            }
          }
          continue
        }

        // Hóa đơn CHƯA THU: cho phép đồng bộ trực tiếp cả hóa đơn lẫn sự kiện legacy (nếu tồn tại)
        if (financialValuesChanged) {
          if (isInitialSaleInvoice && initialSaleEvent && initialLedgerLines) {
            overridesById.set(String(initialSaleEvent._id), { lines: initialLedgerLines })
          } else if (isAddedItemsInvoice) {
            for (const ev of addedEventsByInvoice.get(invKey) || []) {
              const itemId = String(ev.serviceItemId || ev.lines?.[0]?.serviceItemId || '')
              const item = itemId ? current.serviceItems.id(itemId) : null
              if (item) {
                const rebuiltAdded = createServiceSaleEvent(item, current.customerId, ev.occurredAt)
                overridesById.set(String(ev._id), { lines: rebuiltAdded.lines })
              } else {
                overridesById.set(String(ev._id), { lines: [] })
              }
            }
          }
        }

        const prevTotal = Math.round(Number(invoice.total ?? 0))
        const prevCustomerId = String(invoice.customerId)
        invoice.leadId = current.leadId ?? null
        invoice.customerId = current.customerId
        invoice.customerName = customer.fullName
        invoice.customerPhone = customer.phone || ''
        invoice.customerEmail = customer.email || ''
        invoice.customerAddress = customer.address || ''
        invoice.projectName = current.projectName

        if (rebuilt) {
          invoice.items = rebuilt.items
          invoice.subtotal = rebuilt.subtotal
          invoice.discountAmount = rebuilt.discountAmount
          invoice.vatAmount = rebuilt.vatAmount
          invoice.total = rebuilt.total
          if (rebuilt.items.length === 0 && ['DRAFT', 'UNPAID'].includes(invoice.paymentStatus)) {
            // Đã xóa hết gói của hóa đơn bổ sung trên dự án nháp -> hủy vĩnh viễn để không thu nhầm / không mở lại nhầm
            invoice.paymentStatus = 'VOID'
            invoice.statusBeforeVoid = null
            invoice.voidedPermanently = true
            invoice.voidedAt = now
          }
        }

        invoice.$locals.allowProjectCorrection = true
        await invoice.save({ session })

        if (
          invoice.paymentStatus === 'VOID' ||
          Math.round(Number(invoice.total ?? 0)) !== prevTotal ||
          String(invoice.customerId) !== prevCustomerId
        ) {
          await PaymentIntent.updateMany(
            { invoiceId: invoice._id, status: 'PENDING' },
            { $set: { status: 'SUPERSEDED' } },
            { session }
          )
        }
      }

      // Chỉ nhân bản sổ cái khi thực sự có thay đổi trên dòng sổ cái, thông tin khách hàng/dự án, hoặc hủy CHURN cũ
      if (
        activeEvents.length > 0 &&
        (overridesById.size > 0 || customerChange || activeEvents.some(isStaleChurn))
      ) {
        const copiedDocs = buildSupersededEventCopies(
          activeEvents,
          {
            projectId: current._id,
            projectName: current.projectName,
            customerId: current.customerId,
            customerName: customer.fullName,
          },
          overridesById
        ).map((doc) =>
          isStaleChurn(doc)
            ? {
                ...doc,
                eventType: 'ADJUSTMENT',
                serviceItemId: null,
                previousEndDate: null,
                invoiceId: null,
                lines: [],
              }
            : doc
        )
        await FinancialEvent.insertMany(copiedDocs, { session })
      }
      if (adjustmentDocs.length > 0) {
        await InvoiceAdjustment.insertMany(adjustmentDocs, { session })
        adjustmentsCreated = adjustmentDocs.map((doc) => doc.adjustmentNumber)
        // Nếu sau điều chỉnh số dư về đúng 0 (VD: trả giá về bằng tổng cũ kèm đổi giá vốn),
        // createSettlement sẽ không chạy nên cần đối chiếu sổ cái ngay tại đây.
        const affectedInvoices = adjustmentDocs
          .filter((doc) => doc.hasLedgerSnapshot)
          .map((doc) => ({
            doc,
            invoice: invoices.find((inv) => String(inv._id) === String(doc.invoiceId)),
          }))
          .filter(({ invoice }) => invoice && invoice.paymentStatus === 'PAID')
        if (affectedInvoices.length > 0) {
          const balances = await loadInvoiceBalances(
            affectedInvoices.map(({ invoice }) => invoice),
            session
          )
          for (const { doc, invoice } of affectedInvoices) {
            if ((balances.get(String(invoice._id)) ?? 0) === 0) {
              await reconcileLedgerLinesToTarget({
                invoice,
                targetLines: doc.afterLedgerLines || [],
                customerName: customer.fullName,
                effectiveAt: now,
                session,
              })
            }
          }
        }
      }
      for (const { invoice, targetLines } of zeroBalanceReconciles) {
        if (invoice.paymentStatus === 'PAID') {
          await reconcileLedgerLinesToTarget({
            invoice,
            targetLines,
            customerName: customer.fullName,
            effectiveAt: now,
            session,
          })
        }
      }
      if (autoTransition?.to === 'CANCELLED' && previousProjectStatus !== 'CANCELLED') {
        await voidUncollectedInvoices({
          project: current,
          customerName: customer.fullName,
          now,
          session,
        })
      }

    await recordAuditLog({
      req,
      session,
      action: 'PROJECT_UPDATE',
      targetType: 'Project',
      targetId: current._id,
      targetName: current.projectName,
      summary: `Cập nhật dự án "${current.projectName}" (${changes.length} thay đổi)`,
      reason: reason || null,
      details: {
        projectName: current.projectName,
        changes: changes.map((change) => change.detail),
        ...(adjustmentsCreated.length > 0 ? { invoiceAdjustments: adjustmentsCreated } : {}),
      },
    })
    })
  } else {
    await mongoose.connection.transaction(async (session) => {
      await current.save({ session })
      if (!reason) return
      await recordAuditLog({
        req,
        session,
        action: 'PROJECT_UPDATE',
        targetType: 'Project',
        targetId: current._id,
        targetName: current.projectName,
        summary: `Cập nhật dự án "${current.projectName}"`,
        reason,
        details: { projectName: current.projectName },
      })
    })
  }




  return respondWithProject(res, current._id)
})

const buildDeleteProjectAuditDetails = (project) => ({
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
})

const uncollectedInvoiceFilter = (projectId) => ({
  projectId,
  paymentStatus: { $in: UNCOLLECTED_STATUSES },
  total: { $gt: 0 },
})
const UNCOLLECTED_DELETE_REASON =
  'Dự án còn hóa đơn chưa thu tiền. Hãy xác nhận thu tiền hoặc hủy dự án trước khi xóa'

const deleteProject = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
  }
  // Xóa thật. Hóa đơn (Invoice), sổ cái (FinancialEvent), nhật ký (AuditLog) và workspace liên kết được giữ nguyên.
  let project = null
  await mongoose.connection.transaction(async (session) => {
    project = await Project.findById(req.params.id).session(session)
    if (!project) {
      throw Object.assign(new Error('Không tìm thấy dự án'), { statusCode: StatusCodes.NOT_FOUND })
    }
    const hasUncollected = await Invoice.exists(uncollectedInvoiceFilter(project._id)).session(
      session
    )
    const hasOpenTicket = await Ticket.exists({
      projectId: project._id,
      status: { $nin: TERMINAL_TICKET_STATUSES },
    }).session(session)
    const blockReason =
      getDeleteProjectBlockReason(project) ||
      (hasUncollected ? UNCOLLECTED_DELETE_REASON : null) ||
      (hasOpenTicket
        ? 'Dự án đang có ticket chưa đóng. Hãy hoàn tất hoặc hủy ticket trước khi xóa'
        : null)
    if (blockReason) {
      throw Object.assign(new Error(blockReason), { statusCode: StatusCodes.CONFLICT })
    }
    // Workspace là thực thể độc lập: giữ nguyên bảng, thẻ, thành viên và chỉ gỡ liên kết với dự án
    await Workspace.updateMany(
      { projectId: project._id },
      { $set: { projectId: null } },
      { session }
    )
    await Project.deleteOne({ _id: project._id }, { session })
    await recordAuditLog({
      req,
      session,
      action: 'PROJECT_DELETE',
      targetType: 'Project',
      targetId: project._id,
      targetName: project.projectName,
      summary: `Xóa dự án "${project.projectName}"`,
      details: buildDeleteProjectAuditDetails(project),
    })
  })
  return okMessage(res, 'Đã xóa dự án')
})

const bulkDeleteProjects = asyncHandler(async (req, res) => {
  const parsed = parseBulkIds(req.body?.ids)
  if (parsed.error) return fail(res, StatusCodes.BAD_REQUEST, parsed.error)

  const { validIds, invalidFailures } = partitionObjectIds(parsed.ids, 'Không tìm thấy dự án')
  const objectIds = validIds.map((id) => new mongoose.Types.ObjectId(id))

  // Cùng phạm vi với xem / sửa dự án: người không có project.view_all chỉ xóa được dự án mình làm Lead
  const { filter: scopeFilter } = await getProjectScope(req.user)
  let deletedIds = []
  let failed = [...invalidFailures]
  const now = new Date()

  if (objectIds.length > 0) {
    const result = await mongoose.connection.transaction(async (session) => {
      const localDeletedIds = []
      const localFailed = [...invalidFailures]
      const projects = await Project.find({
        _id: { $in: objectIds },
        archivedAt: null,
        ...scopeFilter,
      }).session(session)
      const debtIds = await Invoice.distinct(
        'projectId',
        uncollectedInvoiceFilter({ $in: objectIds }),
        { session }
      )
      const openTicketProjectIds = await Ticket.distinct(
        'projectId',
        {
          projectId: { $in: objectIds },
          status: { $nin: TERMINAL_TICKET_STATUSES },
        },
        { session }
      )
      const projectMap = new Map(projects.map((p) => [String(p._id), p]))
      const withDebt = new Set(debtIds.map(String))
      const withOpenTickets = new Set(openTicketProjectIds.map(String))
      const deletable = []

      for (const id of validIds) {
        const project = projectMap.get(id)
        if (!project) {
          localFailed.push({ id, name: id, reason: 'Không tìm thấy dự án' })
          continue
        }
        const blockReason =
          getDeleteProjectBlockReason(project, now) ||
          (withDebt.has(id) ? UNCOLLECTED_DELETE_REASON : null) ||
          (withOpenTickets.has(id)
            ? 'Dự án đang có ticket chưa đóng. Hãy hoàn tất hoặc hủy ticket trước khi xóa'
            : null)
        if (blockReason) {
          localFailed.push({
            id,
            name: project.projectName,
            reason: `${project.projectName}: ${blockReason}`,
          })
          continue
        }
        deletable.push(project)
      }

      const actuallyDeleted = []
      for (const project of deletable) {
        const deleted = await Project.findOneAndDelete(
          { _id: project._id, status: 'CANCELLED', __v: project.__v },
          { session }
        )
        if (!deleted) {
          localFailed.push({
            id: String(project._id),
            name: project.projectName,
            reason: `${project.projectName}: Trạng thái dự án vừa thay đổi, vui lòng tải lại`,
          })
          continue
        }
        actuallyDeleted.push(project)
        localDeletedIds.push(String(project._id))
      }

      if (actuallyDeleted.length > 0) {
        const deletableObjectIds = actuallyDeleted.map((p) => p._id)
        await Workspace.updateMany(
          { projectId: { $in: deletableObjectIds } },
          { $set: { projectId: null } },
          { session }
        )
        for (const project of actuallyDeleted) {
          await recordAuditLog({
            req,
            session,
            action: 'PROJECT_DELETE',
            targetType: 'Project',
            targetId: project._id,
            targetName: project.projectName,
            summary: `Xóa dự án "${project.projectName}"`,
            details: buildDeleteProjectAuditDetails(project),
          })
        }
      }

      return { deletedIds: localDeletedIds, failed: localFailed }
    })
    deletedIds = result.deletedIds
    failed = result.failed
  }

  return respondBulkDelete(res, {
    deletedIds,
    failed,
    entityLabel: 'dự án',
  })
})

export {
  createProject,
  getProjects,
  getProjectById,
  updateProject,
  deleteProject,
  bulkDeleteProjects,
}
