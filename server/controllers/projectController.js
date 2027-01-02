import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Board from '#models/Board.js'
import Customer from '#models/Customer.js'
import Invoice from '#models/Invoice.js'
import InvoiceAdjustment from '#models/InvoiceAdjustment.js'
import Project from '#models/Project.js'
import Service from '#models/Service.js'
import User from '#models/User.js'
import Workspace from '#models/Workspace.js'
import WorkspaceMember from '#models/WorkspaceMember.js'
import Ticket, { TERMINAL_TICKET_STATUSES } from '#modules/ticket/Ticket.js'
import { consumeTicketAtomically, validateTicketForExecution } from '#modules/ticket/ticketGuard.js'
import { buildDefaultBoard } from '#domain/board.js'
import { getCustomerScope } from '#domain/customerAccess.js'
import { getFinancialEditBlock, isAdminUser } from '#domain/financeRules.js'
import { calculateProjectInvoiceGrossTotal } from '#domain/financials.js'
import { buildSaleInvoiceData, makeInvoiceNumber } from '#domain/invoice.js'
import { getActiveProjectEvents } from '#domain/ledger.js'
import { hasPermission } from '#domain/permissions.js'
import { getProjectScope, roleFromScope, serializeProject } from '#domain/projectAccess.js'
import { applyAutoStatus } from '#domain/projectAutoStatus.js'
import { calculateEndDate, resolveServiceItemEndDate } from '#domain/serviceDates.js'
import {
  PROJECT_STATUSES,
  RENEWED_ITEM_ID_FIELDS,
  RENEWED_ITEM_LOCKED_FIELDS,
  UNCOLLECTED_DELETE_REASON,
  buildDeleteProjectAuditDetails,
  hasServiceItemsChanged,
  normalizeWorkspaceName,
  uncollectedInvoiceFilter,
  validateProjectMoneyFields,
} from '#services/projectHelpers.js'
import {
  PROJECT_FIELDS,
  SERVICE_ITEM_FIELDS,
  SYSTEM_ITEM_FIELDS,
  attachRenewalPricing,
  describeProjectChanges,
  getDeleteProjectBlockReason,
  getProjectMembersList,
  loadActiveLedgerByProject,
  pick,
  populateProject,
  resolveCatalogItems,
  respondWithProject,
  validateServiceAndVendorRefs,
  valuesMatch,
  withFinancials,
} from '#services/projectService.js'
import { applyProjectFinancialUpdatesInTx } from '#services/projectUpdateLedgerService.js'
import { getLinkedWorkspace } from '#services/workspaceService.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { parseBulkIds, partitionObjectIds, respondBulkDelete } from '#utils/bulkDelete.js'
import { SYSTEM_ACTOR_NAME } from '#utils/constants.js'
import { formatVND, unitLabel } from '#utils/format.js'
import { toIdString } from '#utils/ids.js'
import {
  buildPaginationMeta,
  buildSearchRegex,
  getAsString,
  parsePagination,
  readSearchQuery,
} from '#utils/pagination.js'
import { fail, ok, okMessage } from '#utils/response.js'
import { parseDeadline } from '#utils/time.js'

const createProject = asyncHandler(async (req, res) => {
  const { serviceItems = [] } = req.body
  if (!Array.isArray(serviceItems)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Danh sách gói dịch vụ không hợp lệ')
  }
  const base = pick(req.body, PROJECT_FIELDS)
  const moneyError = validateProjectMoneyFields(base)
  if (moneyError) return fail(res, StatusCodes.BAD_REQUEST, moneyError)

  if (Object.hasOwn(base, 'deadline')) {
    const parsed = parseDeadline(base.deadline)
    if (parsed.error) return fail(res, StatusCodes.BAD_REQUEST, 'Hạn bàn giao không hợp lệ')
    base.deadline = parsed.value
  }

  const customer = mongoose.isValidObjectId(base.customerId)
    ? await Customer.findOne({ _id: base.customerId, ...getCustomerScope(req.user) })
    : null
  if (!customer) return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng')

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

  const catalog = await resolveCatalogItems(
    serviceItems.map((rawItem) => pick(rawItem, SERVICE_ITEM_FIELDS))
  )
  if (catalog.error) return fail(res, StatusCodes.BAD_REQUEST, catalog.error)

  const normalizedItems = []
  for (const item of catalog.items) {
    const start = item.startDate ? new Date(item.startDate) : new Date()
    if (Number.isNaN(start.getTime())) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Ngày bắt đầu gói dịch vụ không hợp lệ')
    }
    normalizedItems.push({
      ...item,
      isInitial: true,
      startDate: start,
      endDate: calculateEndDate(start, item.duration, item.durationUnit),
      status: 'PENDING_PAYMENT',
      reminder30SentAt: null,
    })
  }

  const refError = await validateServiceAndVendorRefs(normalizedItems)
  if (refError) return fail(res, StatusCodes.BAD_REQUEST, refError)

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

  base.status = 'DRAFT'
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
          [{ workspaceId, userId: leadId, role: 'LEAD', addedBy: req.user?._id ?? null }],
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
  if (!project) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')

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

const updateProject = asyncHandler(async (req, res) => {
  const current = await Project.findOne({ _id: req.params.id, archivedAt: null })
  if (!current) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')

  const previousFinancialState = {
    websiteDevFee: current.websiteDevFee,
    websiteDevCost: current.websiteDevCost,
    discount: current.discount,
    serviceItems: current.serviceItems.map((item) => item.toObject()),
  }
  const payload = pick(req.body, PROJECT_FIELDS)
  const moneyError = validateProjectMoneyFields(payload)
  if (moneyError) return fail(res, StatusCodes.BAD_REQUEST, moneyError)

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
          if (
            idFields.some(
              (field) =>
                raw[field] !== undefined && toIdString(existing[field]) !== toIdString(raw[field])
            )
          ) {
            return false
          }
          return valueFields.every(
            (field) => raw[field] === undefined || valuesMatch(existing[field], raw[field])
          )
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
        return fail(
          res,
          StatusCodes.BAD_REQUEST,
          'Không thêm gói qua API sửa dự án; vui lòng dùng chức năng thêm gói'
        )
      }
    }
  }

  if (Object.hasOwn(payload, 'deadline')) {
    const parsed = parseDeadline(payload.deadline)
    if (parsed.error) return fail(res, StatusCodes.BAD_REQUEST, 'Hạn bàn giao không hợp lệ')
    payload.deadline = parsed.value
  }

  let customerChange = null
  let nextCustomer = null
  if (Object.hasOwn(payload, 'customerId')) {
    if (!mongoose.isValidObjectId(payload.customerId)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng')
    }
    const isChangingCustomer = String(payload.customerId) !== String(current.customerId)
    nextCustomer = await Customer.findOne({
      _id: payload.customerId,
      ...(isChangingCustomer ? getCustomerScope(req.user) : {}),
    }).lean()
    if (!nextCustomer) return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng')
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

    const catalog = await resolveCatalogItems(
      req.body.serviceItems.map((rawItem) => pick(rawItem, [...SERVICE_ITEM_FIELDS, '_id'])),
      { existingItems: current.serviceItems }
    )
    if (catalog.error) return fail(res, StatusCodes.BAD_REQUEST, catalog.error)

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
      const end = resolveServiceItemEndDate({
        existing,
        start,
        duration: item.duration ?? existing?.duration,
        durationUnit: item.durationUnit ?? existing?.durationUnit,
      })
      if (kept.status === 'EXPIRED' && end > now) kept.status = 'ACTIVE'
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
    if (refError) return fail(res, StatusCodes.BAD_REQUEST, refError)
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
      const users = await User.find({ _id: { $in: [current.leadId, nextLeadId].filter(Boolean) } })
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
      if (current.completedAt && !current.completedLeadId) {
        current.completedLeadId = current.leadId
      }
    }
  }

  const changes = describeProjectChanges(current, payload)
  if (customerChange) changes.push({ detail: customerChange.detail })
  if (leadChange) changes.push({ detail: leadChange.detail })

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
      (!valuesMatch(old.startDate, item.startDate) || Number(old.duration) !== Number(item.duration))
    )
  })
  if (termChanged && !reason) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Đổi ngày bắt đầu / thời lượng gói phải nhập lý do')
  }

  const [projectInvoices, adjustedIdsRaw, preCheckEvents] = await Promise.all([
    Invoice.find({ projectId: current._id }).select('paymentStatus').lean(),
    InvoiceAdjustment.distinct('invoiceId', { projectId: current._id }),
    getActiveProjectEvents(current._id),
  ])
  const previousIds = new Set(previousFinancialState.serviceItems.map((o) => String(o._id)))
  const block = getFinancialEditBlock({
    user: req.user,
    events: preCheckEvents,
    invoices: projectInvoices,
    adjustedInvoiceIds: new Set(adjustedIdsRaw.map(String)),
    removedItemIds,
    addsItems: current.serviceItems.some((item) => !previousIds.has(String(item._id))),
    customerChanged: Boolean(customerChange),
    financialChanged: financialValuesChanged,
    now,
  })
  if (block) return fail(res, block.status, block.message)

  const preAddedIds = new Set(
    preCheckEvents
      .filter((ev) => ev.eventType === 'SALE' && !ev.isInitial)
      .map((ev) => String(ev.serviceItemId || ev.lines?.[0]?.serviceItemId || ''))
      .filter(Boolean)
  )
  const initialGrossTotal = calculateProjectInvoiceGrossTotal({
    websiteDevFee: current.websiteDevFee,
    serviceItems: current.serviceItems.filter(
      (item) => item.isInitial !== false && !preAddedIds.has(String(item._id))
    ),
  })
  if (Number(current.discount || 0) > initialGrossTotal) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Giảm giá không được lớn hơn tổng hóa đơn gốc')
  }

  const customer = nextCustomer || (await Customer.findById(current.customerId).lean())
  if (!customer) return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng của dự án')

  if (changes.length > 0) {
    current.history.push({
      updatedBy: req.user?.displayName || SYSTEM_ACTOR_NAME,
      summary: 'Cập nhật dự án',
      changes: changes.map((change) => ({ ...change, reason })),
    })
    await mongoose.connection.transaction(async (session) => {
      const adjustmentsCreated = await applyProjectFinancialUpdatesInTx({
        session,
        current,
        customer,
        reqUser: req.user,
        reason,
        now,
        previousFinancialState,
        financialValuesChanged,
        customerChange,
        leadChange,
        removedItemIds,
        autoTransition,
        previousProjectStatus,
      })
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

const deleteProject = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
  }
  await mongoose.connection.transaction(async (session) => {
    const project = await Project.findById(req.params.id).session(session)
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
        { projectId: { $in: objectIds }, status: { $nin: TERMINAL_TICKET_STATUSES } },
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
        await Workspace.updateMany(
          { projectId: { $in: actuallyDeleted.map((p) => p._id) } },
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

  return respondBulkDelete(res, { deletedIds, failed, entityLabel: 'dự án' })
})

export {
  createProject,
  getProjects,
  getProjectById,
  updateProject,
  deleteProject,
  bulkDeleteProjects,
}
