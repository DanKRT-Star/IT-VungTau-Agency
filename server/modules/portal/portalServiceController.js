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
    .populate('serviceItems.serviceId', 'name code')
    .sort({ createdAt: -1, _id: -1 })
    .lean()

  const [ledgerByProject, packagesByService] = await Promise.all([
    loadActiveLedgerByProject(projects.map((p) => p._id)),
    loadPackagesMap(projects),
  ])

  return projects.map((project) =>
    toPortalProjectDto(
      withFinancials(project, ledgerByProject.get(String(project._id))),
      packagesByService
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
    .populate('serviceItems.serviceId', 'name code')
    .lean()

  if (!project) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
  }

  const [activeEvents, packagesByService] = await Promise.all([
    getActiveProjectEvents(project._id),
    loadPackagesMap([project]),
  ])

  return ok(res, toPortalProjectDto(withFinancials(project, activeEvents), packagesByService))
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
