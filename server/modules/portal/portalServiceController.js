import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Project from '#models/Project.js'
import Service from '#models/Service.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { PROJECT_STATUSES } from '#utils/constants.js'
import { toIdString } from '#utils/ids.js'
import { buildSearchRegex, getAsString, readSearchQuery } from '#utils/pagination.js'
import { fail, ok } from '#utils/response.js'
import { loadActiveLedgerByProject, withFinancials } from '#services/projectService.js'
import { getActiveProjectEvents } from '#domain/ledger.js'
import { createTicketRecord } from '#modules/ticket/ticketService.js'
import { findTicketStaffRecipients, notifyUsers } from '#modules/notification/notificationService.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { loadPublicProgressMap, loadReviewMapForCustomer } from '#modules/review/reviewService.js'
import { toPortalProjectDto } from './portalDto.js'

const PORTAL_PROJECT_SELECT = '-websiteDevCost -financialEvents -history -statusHistory -autoPaused -__v'

const loadPackagesMap = async (projects) => {
  const serviceIds = [
    ...new Set(
      projects
        .flatMap((project) => project.serviceItems || [])
        .map((item) => toIdString(item.serviceId))
        .filter(mongoose.isValidObjectId)
    ),
  ]
  if (serviceIds.length === 0) return new Map()
  const services = await Service.find({ _id: { $in: serviceIds } })
    .select('packages')
    .lean()
  return new Map(services.map((svc) => [String(svc._id), svc.packages || []]))
}

const buildServicesSummary = (projects) => {
  let totalServices = 0
  let activeServices = 0
  let pendingPaymentServices = 0
  let expiringSoonServices = 0
  let expiredServices = 0
  let cancelledServices = 0

  for (const project of projects) {
    for (const item of project.serviceItems || []) {
      totalServices += 1
      if (item.status === 'PENDING_PAYMENT') pendingPaymentServices += 1
      else if (item.status === 'EXPIRING_SOON') expiringSoonServices += 1
      else if (item.status === 'EXPIRED') expiredServices += 1
      else if (item.status === 'CANCELLED') cancelledServices += 1
      else if (item.status === 'ACTIVE') activeServices += 1
    }
  }

  return {
    totalProjects: projects.length,
    totalServices,
    activeServices,
    pendingPaymentServices,
    expiringSoonServices,
    expiredServices,
    cancelledServices,
  }
}

const fetchCustomerProjectsDto = async (customerId, { status = '', searchValue = '' } = {}) => {
  const conditions = [{ customerId, archivedAt: null }]
  if (status && status !== 'all') {
    conditions.push({ status })
  }
  const regex = buildSearchRegex(searchValue)
  if (regex) {
    const matchingServices = await Service.find({ name: regex }).select('_id').lean()
    const orConditions = [{ projectName: regex }, { 'serviceItems.packageName': regex }]
    if (matchingServices.length > 0) {
      orConditions.push({ 'serviceItems.serviceId': { $in: matchingServices.map((s) => s._id) } })
    }
    conditions.push({ $or: orConditions })
  }

  const filter = conditions.length > 1 ? { $and: conditions } : conditions[0]
  const projects = await Project.find(filter)
    .select(PORTAL_PROJECT_SELECT)
    .populate('leadId', 'displayName phone')
    .populate('completedLeadId', 'displayName phone')
    .populate('serviceItems.serviceId', 'name code')
    .sort({ createdAt: -1, _id: -1 })
    .lean()

  const [ledgerByProject, packagesByService, progressMap, reviewMap] = await Promise.all([
    loadActiveLedgerByProject(projects.map((p) => p._id)),
    loadPackagesMap(projects),
    loadPublicProgressMap(projects),
    loadReviewMapForCustomer(customerId, 'PROJECT', projects.map((p) => p._id)),
  ])

  return projects.map((project) =>
    toPortalProjectDto(
      withFinancials(project, ledgerByProject.get(String(project._id))),
      packagesByService,
      {
        publicProgress: progressMap.get(String(project._id)) ?? null,
        review: reviewMap.get(String(project._id)) ?? null,
      }
    )
  )
}

export const getPortalServices = asyncHandler(async (req, res) => {
  const search = readSearchQuery(req.query.q)
  if (search.error) return fail(res, StatusCodes.BAD_REQUEST, search.error)

  const status = getAsString(req.query.status)
  if (status && status !== 'all' && !PROJECT_STATUSES.includes(status)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái dự án không hợp lệ')
  }

  const projects = await fetchCustomerProjectsDto(req.customer._id, {
    status,
    searchValue: search.value,
  })

  return ok(res, {
    projects,
    summary: buildServicesSummary(projects),
  })
})

export const getPortalProjects = asyncHandler(async (req, res) => {
  const search = readSearchQuery(req.query.q)
  if (search.error) return fail(res, StatusCodes.BAD_REQUEST, search.error)

  const status = getAsString(req.query.status)
  if (status && status !== 'all' && !PROJECT_STATUSES.includes(status)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái dự án không hợp lệ')
  }

  const projects = await fetchCustomerProjectsDto(req.customer._id, {
    status,
    searchValue: search.value,
  })

  return ok(res, projects)
})

export const getPortalProjectById = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
  }

  const project = await Project.findOne({
    _id: req.params.id,
    customerId: req.customer._id,
    archivedAt: null,
  })
    .select(PORTAL_PROJECT_SELECT)
    .populate('leadId', 'displayName phone')
    .populate('completedLeadId', 'displayName phone')
    .populate('serviceItems.serviceId', 'name code')
    .lean()

  if (!project) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
  }

  const [activeEvents, packagesByService, progressMap, reviewMap] = await Promise.all([
    getActiveProjectEvents(project._id),
    loadPackagesMap([project]),
    loadPublicProgressMap([project]),
    loadReviewMapForCustomer(req.customer._id, 'PROJECT', [project._id]),
  ])

  return ok(
    res,
    toPortalProjectDto(withFinancials(project, activeEvents), packagesByService, {
      publicProgress: progressMap.get(String(project._id)) ?? null,
      review: reviewMap.get(String(project._id)) ?? null,
    })
  )
})

// Danh mục gói dịch vụ công khai cho khách chọn khi gửi ticket (tuyệt đối không trả costPrice / vendorId)
export const getPortalCatalog = asyncHandler(async (req, res) => {
  const services = await Service.find()
    .select('name code description packages._id packages.packageName packages.sellingPrice packages.vatRate packages.unitPeriod')
    .sort({ name: 1 })
    .lean()

  const data = services.map((svc) => ({
    _id: svc._id,
    name: svc.name,
    code: svc.code,
    description: svc.description || '',
    packages: (svc.packages || []).map((pkg) => ({
      _id: pkg._id,
      packageName: pkg.packageName,
      sellingPrice: Number(pkg.sellingPrice || 0),
      vatRate: Number(pkg.vatRate ?? 0),
      unitPeriod: pkg.unitPeriod,
    })),
  }))

  return ok(res, data)
})

// POST /api/v1/portal/projects/:id/accept
export const acceptPortalProject = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
  }
  const project = await Project.findOne({
    _id: req.params.id,
    customerId: req.customer._id,
    archivedAt: null,
  })
  if (!project) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
  if (project.status === 'CANCELLED') {
    return fail(res, StatusCodes.CONFLICT, 'Dự án đã bị hủy, không thể xác nhận nghiệm thu.')
  }
  if (project.handover?.acceptanceStatus !== 'AWAITING_ACCEPTANCE') {
    return fail(
      res,
      StatusCodes.CONFLICT,
      'Dự án hiện chưa ở trạng thái chờ nghiệm thu.'
    )
  }

  const now = new Date()
  const updated = await Project.findOneAndUpdate(
    {
      _id: project._id,
      customerId: req.customer._id,
      __v: project.__v,
      'handover.acceptanceStatus': 'AWAITING_ACCEPTANCE',
    },
    {
      $set: {
        'handover.acceptanceStatus': 'ACCEPTED',
        'handover.acceptedAt': now,
      },
      $inc: { __v: 1 },
    },
    { returnDocument: 'after' }
  )
  if (!updated) {
    return fail(res, StatusCodes.CONFLICT, 'Trạng thái bàn giao vừa thay đổi, vui lòng tải lại trang.')
  }

  await recordAuditLog({
    req,
    actorId: null,
    action: 'PROJECT_ACCEPT',
    targetType: 'Project',
    targetId: updated._id,
    targetName: updated.projectName,
    summary: `Khách hàng "${req.customer.fullName}" xác nhận nghiệm thu dự án "${updated.projectName}"`,
  })

  const recipients = await findTicketStaffRecipients({
    customer: req.customer,
    project: updated,
    includeProfileApprovers: true,
  })
  await notifyUsers(recipients, {
    type: 'PROJECT_ACCEPTED',
    title: `${req.customer.fullName} đã nghiệm thu dự án`,
    body: updated.projectName,
    link: `/projects/${updated._id}`,
  })

  const freshProject = await Project.findById(updated._id)
    .select(PORTAL_PROJECT_SELECT)
    .populate('leadId', 'displayName phone')
    .populate('completedLeadId', 'displayName phone')
    .populate('serviceItems.serviceId', 'name code')
    .lean()
  const [activeEvents, packagesByService, progressMap, reviewMap] = await Promise.all([
    getActiveProjectEvents(updated._id),
    loadPackagesMap([freshProject]),
    loadPublicProgressMap([freshProject]),
    loadReviewMapForCustomer(req.customer._id, 'PROJECT', [updated._id]),
  ])
  return ok(
    res,
    toPortalProjectDto(withFinancials(freshProject, activeEvents), packagesByService, {
      publicProgress: progressMap.get(String(updated._id)) ?? null,
      review: reviewMap.get(String(updated._id)) ?? null,
    })
  )
})

// POST /api/v1/portal/projects/:id/request-revision
export const requestPortalProjectRevision = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
  }
  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : ''
  if (!note) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng mô tả nội dung cần chỉnh sửa.')
  }
  if (note.length > 1000) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Nội dung chỉnh sửa tối đa 1000 ký tự.')
  }

  const project = await Project.findOne({
    _id: req.params.id,
    customerId: req.customer._id,
    archivedAt: null,
  })
  if (!project) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
  if (project.status === 'CANCELLED') {
    return fail(res, StatusCodes.CONFLICT, 'Dự án đã bị hủy, không thể gửi yêu cầu chỉnh sửa.')
  }
  if (project.handover?.acceptanceStatus !== 'AWAITING_ACCEPTANCE') {
    return fail(
      res,
      StatusCodes.CONFLICT,
      'Chỉ có thể gửi yêu cầu chỉnh sửa khi dự án đang chờ nghiệm thu.'
    )
  }

  const now = new Date()
  const updated = await Project.findOneAndUpdate(
    {
      _id: project._id,
      customerId: req.customer._id,
      __v: project.__v,
      'handover.acceptanceStatus': 'AWAITING_ACCEPTANCE',
    },
    {
      $set: {
        'handover.acceptanceStatus': 'REVISION_REQUESTED',
        'handover.revisionNote': note,
        'handover.revisionRequestedAt': now,
      },
      $inc: { __v: 1 },
    },
    { returnDocument: 'after' }
  )
  if (!updated) {
    return fail(res, StatusCodes.CONFLICT, 'Trạng thái bàn giao vừa thay đổi, vui lòng tải lại trang.')
  }

  let ticket
  try {
    ticket = await createTicketRecord({
      req,
      type: 'OTHER',
      customer: req.customer,
      project: updated,
      title: `Yêu cầu chỉnh sửa bàn giao: ${updated.projectName}`.slice(0, 200),
      description: note,
      createdByType: 'customer',
      actorCustomer: req.customer,
    })
  } catch (err) {
    // Khôi phục trạng thái bàn giao nếu tạo ticket thất bại để dự án không bị kẹt REVISION_REQUESTED không có ticket
    await Project.updateOne(
      { _id: updated._id, 'handover.acceptanceStatus': 'REVISION_REQUESTED', 'handover.revisionTicketId': null },
      {
        $set: {
          'handover.acceptanceStatus': 'AWAITING_ACCEPTANCE',
          'handover.revisionNote': '',
          'handover.revisionRequestedAt': null,
        },
        $inc: { __v: 1 },
      }
    ).catch(() => {})
    throw err
  }

  await Project.updateOne(
    { _id: updated._id },
    { $set: { 'handover.revisionTicketId': ticket._id }, $inc: { __v: 1 } }
  )

  const recipients = await findTicketStaffRecipients({
    customer: req.customer,
    project: updated,
    includeProfileApprovers: true,
  })
  await notifyUsers(recipients, {
    type: 'PROJECT_REVISION_REQUESTED',
    title: `${req.customer.fullName} yêu cầu chỉnh sửa bàn giao`,
    body: `${updated.projectName}: ${note}`.slice(0, 280),
    link: `/projects/${updated._id}`,
  })

  return ok(res, { ticketId: ticket._id, ticketNumber: ticket.ticketNumber }, StatusCodes.CREATED)
})
