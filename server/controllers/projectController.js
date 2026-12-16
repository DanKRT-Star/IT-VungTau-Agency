import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Project from '#models/Project.js'
import Customer from '#models/Customer.js'
import User from '#models/User.js'
import Invoice from '#models/Invoice.js'
import Board from '#models/Board.js'
import Workspace from '#models/Workspace.js'
import WorkspaceMember from '#models/WorkspaceMember.js'
import { fail, ok, okMessage } from '#utils/response.js'
import { getProjectScope, roleFromScope, serializeProject } from '#utils/projectAccess.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { buildDefaultBoard } from '#utils/board.js'
import {
  buildAddedItemsInvoiceData,
  buildSaleInvoiceData,
  makeInvoiceNumber,
} from '#utils/invoice.js'
import {
  calculateProjectInvoiceGrossTotal,
  createFinancialAdjustmentEvent,
  createInitialSaleEvent,
  createServiceSaleEvent,
} from '#utils/financials.js'
import { recordLedgerEvents } from '#utils/ledger.js'
import { applyAutoStatus } from '#utils/projectAutoStatus.js'
import { calculateEndDate } from '#utils/serviceDates.js'
import { formatVND, unitLabel } from '#utils/format.js'
import { parseDeadline } from '#utils/time.js'
import {
  PROJECT_FIELDS,
  SERVICE_ITEM_FIELDS,
  SYSTEM_ITEM_FIELDS,
  describeProjectChanges,
  getDeleteProjectBlockReason,
  getProjectMembersList,
  pick,
  populateProject,
  respondWithProject,
  withFinancials,
} from '#services/projectService.js'
import { getLinkedWorkspace } from '#services/workspaceService.js'
import { SYSTEM_ACTOR_NAME } from '#utils/constants.js'
import { asyncHandler } from '#utils/asyncHandler.js'

const normalizeWorkspaceName = (value) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 100) : ''

// Đổi PM phụ trách dự án thì đồng bộ lead của workspace đang liên kết (nếu có):
// PM cũ về MEMBER, PM mới lên LEAD. Xóa hàm này nếu muốn lead workspace hoàn toàn độc lập.
const syncLinkedWorkspaceLead = async (projectId, { previousLeadId, nextLeadId }, actorId) => {
  const workspace = await Workspace.findOne({ projectId, archivedAt: null }).select('_id').lean()
  if (!workspace) return
  if (previousLeadId) {
    await WorkspaceMember.updateOne(
      { workspaceId: workspace._id, userId: previousLeadId, role: 'LEAD' },
      { $set: { role: 'MEMBER' } }
    )
  }
  if (nextLeadId) {
    await WorkspaceMember.updateOne(
      { workspaceId: workspace._id, userId: nextLeadId },
      { $set: { role: 'LEAD' }, $setOnInsert: { addedBy: actorId ?? null } },
      { upsert: true }
    )
  }
}

const createProject = asyncHandler(async (req, res) => {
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
  const initialSale = createInitialSaleEvent(project, soldAt)
  const invoice = new Invoice(buildSaleInvoiceData(project, customer, soldAt))
  invoice.invoiceNumber = makeInvoiceNumber(invoice._id, soldAt)
  let workspaceId = null
  await mongoose.connection.transaction(async (session) => {
    await project.save({ session })
    await invoice.save({ session })
    if (wantWorkspace) {
      // Workspace liên kết: PM phụ trách dự án làm lead, kèm bảng mặc định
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
    await recordLedgerEvents(
      [initialSale],
      {
        projectId: project._id,
        projectName: project.projectName,
        leadId: project.leadId,
        customerName: customer.fullName,
        invoiceId: invoice._id,
      },
      session
    )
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
      workspaceId,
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
})

const getProjects = asyncHandler(async (req, res) => {
  const { filter } = await getProjectScope(req.user)
  const projects = await populateProject(
    Project.find({ archivedAt: null, ...filter }).select('-financialEvents -history -statusHistory')
  ).sort({ createdAt: -1 })

  return ok(
    res,
    projects.map((p) => serializeProject(withFinancials(p), roleFromScope(req.user, p)))
  )
})

const getProjectById = asyncHandler(async (req, res) => {
  const project = await populateProject(Project.findOne({ _id: req.params.id, archivedAt: null }))
  if (!project) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
  }
  // Dự án không còn thành viên riêng: `members` là thành viên của workspace đang liên kết (rỗng nếu chưa có)
  const [members, workspace] = await Promise.all([
    getProjectMembersList(project._id),
    getLinkedWorkspace(project._id),
  ])
  const serialized = serializeProject(withFinancials(project), req.projectAccess.role)

  return ok(res, {
    ...serialized,
    members,
    workspace: workspace ? { _id: workspace._id, name: workspace.name } : null,
  })
})

const updateProject = asyncHandler(async (req, res) => {
  const current = await Project.findOne({ _id: req.params.id, archivedAt: null })
  if (!current) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
  }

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
    Object.hasOwn(payload, 'customerId') &&
    (!mongoose.isValidObjectId(payload.customerId) ||
      !(await Customer.exists({ _id: payload.customerId })))
  ) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng')
  }
  const reason = typeof req.body.defaultReason === 'string' ? req.body.defaultReason.trim() : ''

  if (Array.isArray(req.body.serviceItems)) {
    payload.serviceItems = req.body.serviceItems.map((rawItem) => {
      const item = pick(rawItem, [...SERVICE_ITEM_FIELDS, '_id'])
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

      // Sửa chỗ này: nếu startDate đổi so với gói cũ thì tính lại endDate theo ngày bắt đầu mới
      const startChanged =
        rawItem.startDate !== undefined &&
        existing?.startDate &&
        new Date(rawItem.startDate).getTime() !== new Date(existing.startDate).getTime()

      const end =
        rawItem.endDate !== undefined && !startChanged
          ? new Date(rawItem.endDate)
          : calculateEndDate(start, duration, durationUnit)

      return { ...item, ...kept, startDate: start, endDate: end }
    })
  }

  const financialFieldsChanged =
    Object.hasOwn(payload, 'websiteDevFee') ||
    Object.hasOwn(payload, 'discount') ||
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

  let leadChange = null
  if (Object.hasOwn(req.body, 'leadId') && req.user.role === 'admin') {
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
    }
  }

  const changes = describeProjectChanges(current, payload)
  if (leadChange) changes.push({ detail: leadChange.detail })
  current.set(payload)
  applyAutoStatus(current)
  // Sự kiện tài chính ghi vào sổ cái (FinancialEvent), không còn nằm trong Project
  const ledgerEvents = []
  const adjustment = createFinancialAdjustmentEvent(previousFinancialState, current, new Date())
  if (adjustment) ledgerEvents.push(adjustment) // điều chỉnh: không có hóa đơn đi kèm
  const saleEvents = []
  for (const item of current.serviceItems) {
    if (!existingItemIds.has(String(item._id))) {
      saleEvents.push(createServiceSaleEvent(item, current.customerId, new Date()))
    }
  }
  if (changes.length > 0) {
    current.history.push({
      updatedBy: req.user?.displayName || SYSTEM_ACTOR_NAME,
      summary: 'Cập nhật dự án',
      changes: changes.map((change) => ({ ...change, reason })),
    })
  }

  const addedItems = current.serviceItems.filter((item) => !existingItemIds.has(String(item._id)))
  let addedInvoice = null
  let ledgerCustomer = null
  if (addedItems.length > 0) {
    const invoiceCustomer = await Customer.findById(current.customerId)
    if (!invoiceCustomer) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Không tìm thấy khách hàng của dự án')
    }
    ledgerCustomer = invoiceCustomer
    const issuedAt = new Date()
    addedInvoice = new Invoice(
      buildAddedItemsInvoiceData(current, invoiceCustomer, addedItems, issuedAt)
    )
    addedInvoice.invoiceNumber = makeInvoiceNumber(addedInvoice._id, issuedAt)
    for (const event of saleEvents) event.invoiceId = addedInvoice._id
  }
  ledgerEvents.push(...saleEvents)
  if (ledgerEvents.length > 0 && !ledgerCustomer) {
    ledgerCustomer = await Customer.findById(current.customerId).select('fullName').lean()
  }

  if (addedInvoice || ledgerEvents.length > 0) {
    await mongoose.connection.transaction(async (session) => {
      await current.save({ session })
      if (addedInvoice) await addedInvoice.save({ session })
      await recordLedgerEvents(
        ledgerEvents,
        {
          projectId: current._id,
          projectName: current.projectName,
          leadId: current.leadId,
          customerName: ledgerCustomer?.fullName,
        },
        session
      )
    })
  } else {
    await current.save()
  }

  if (leadChange) {
    await syncLinkedWorkspaceLead(current._id, leadChange, req.user._id)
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
})

const deleteProject = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
  }
  // Xóa thật. Hóa đơn (Invoice), sổ cái (FinancialEvent), nhật ký (AuditLog) và workspace liên kết được giữ nguyên.
  const project = await Project.findById(req.params.id)
  if (!project) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
  }
  const blockReason = getDeleteProjectBlockReason(project)
  if (blockReason) {
    return fail(res, StatusCodes.CONFLICT, blockReason)
  }
  await mongoose.connection.transaction(async (session) => {
    // Workspace là thực thể độc lập: giữ nguyên bảng, thẻ, thành viên và chỉ gỡ liên kết với dự án
    await Workspace.updateMany({ projectId: project._id }, { $set: { projectId: null } }, { session })
    await Project.deleteOne({ _id: project._id }, { session })
  })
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
  return okMessage(res, 'Đã xóa dự án')
})

export { createProject, getProjects, getProjectById, updateProject, deleteProject }