import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Service from '#models/Service.js'
import Vendor from '#models/Vendor.js'
import Project from '#models/Project.js'
import Invoice from '#models/Invoice.js'
import { fail, ok, okPaged, okMessage } from '#utils/response.js'
import { pick } from '#utils/pick.js'
import { getAuditChanges, recordAuditLog } from '#utils/auditLogger.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { MAX_BULK_ITEMS, respondBulkDelete } from '#utils/bulkDelete.js'
import {
  buildPaginationMeta,
  buildSearchRegex,
  getAsString,
  parsePagination,
  readSearchQuery,
} from '#utils/pagination.js'

const VENDOR_FIELDS = 'name taxCode'
const SERVICE_AUDIT_FIELDS = ['name', 'code', 'description', 'packages']
// Gói dịch vụ chỉ được thêm / sửa / xóa qua các endpoint /packages riêng,
// để không ghi đè cả mảng làm mất _id mà dự án đang tham chiếu (packageId).
const SERVICE_EDITABLE_FIELDS = ['name', 'code', 'description']
const PACKAGE_AUDIT_FIELDS = [
  'vendorId',
  'packageName',
  'costPrice',
  'sellingPrice',
  'vatRate',
  'unitPeriod',
]
const IN_USE_ITEM_STATUSES = ['ACTIVE', 'EXPIRING_SOON']
const DELETION_ITEM_STATUSES = ['PENDING_PAYMENT', 'ACTIVE', 'EXPIRING_SOON']
const MAX_PACKAGE_PRICE = 100_000_000_000

const sanitizePackage = (rawPackage) => pick(rawPackage, PACKAGE_AUDIT_FIELDS)

const validatePackagePricing = (pkg) => {
  for (const [field, label] of [
    ['costPrice', 'Giá vốn'],
    ['sellingPrice', 'Giá bán'],
  ]) {
    if (!Object.hasOwn(pkg, field)) continue
    const raw = pkg[field]
    if (typeof raw !== 'number' && (typeof raw !== 'string' || raw.trim() === '')) {
      return `${label} gói dịch vụ phải là số nguyên không âm hợp lệ.`
    }
    const num = Number(raw)
    if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0 || num > MAX_PACKAGE_PRICE) {
      return `${label} gói dịch vụ phải là số nguyên từ 0 đến ${MAX_PACKAGE_PRICE.toLocaleString('vi-VN')}đ.`
    }
    pkg[field] = num
  }
  return null
}

const getPendingAddUsage = async (session = null) => {
  const query = Invoice.find({
    paymentStatus: { $in: ['DRAFT', 'UNPAID'] },
    appliedAt: null,
    'pendingAction.type': 'SERVICE_ADD',
  }).select('pendingAction.items')
  if (session) query.session(session)
  const invoices = await query.lean()
  const pkgCounts = new Map()
  const serviceCounts = new Map()
  for (const inv of invoices) {
    const seenPkg = new Set()
    const seenSvc = new Set()
    for (const entry of inv.pendingAction?.items || []) {
      const pid = String(entry?.packageId || '')
      const sid = String(entry?.serviceId || '')
      if (pid && !seenPkg.has(pid)) {
        seenPkg.add(pid)
        pkgCounts.set(pid, (pkgCounts.get(pid) || 0) + 1)
      }
      if (sid && !seenSvc.has(sid)) {
        seenSvc.add(sid)
        serviceCounts.set(sid, (serviceCounts.get(sid) || 0) + 1)
      }
    }
  }
  return { pkgCounts, serviceCounts }
}

const normalizeText = (value) =>
  String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()

const idString = (value) => String(value?._id ?? value ?? '')

// Hai gói được coi là trùng khi cùng nhà cung cấp và cùng tên gói (không phân biệt hoa/thường, khoảng trắng thừa)
const isSamePackage = (a, b) =>
  !!a.vendorId &&
  !!b.vendorId &&
  idString(a.vendorId) === idString(b.vendorId) &&
  normalizeText(a.packageName) !== '' &&
  normalizeText(a.packageName) === normalizeText(b.packageName)

const findDuplicatePackage = (packages, candidate, ignoreId = null) =>
  packages.find(
    (pkg) =>
      (!ignoreId || idString(pkg._id) !== idString(ignoreId)) && isSamePackage(pkg, candidate)
  )

const duplicatePackageMessage = (candidate, serviceName) =>
  `Gói "${String(candidate.packageName).trim()}" của nhà cung cấp này đã tồn tại trong loại dịch vụ "${serviceName}".`

const normalizeCode = (value) =>
  value === undefined || value === null ? '' : String(value).trim().toUpperCase()

const assertVendorsExist = async (vendorIds) => {
  const uniqueIds = [...new Set(vendorIds.filter(Boolean).map(String))]
  if (uniqueIds.length === 0) return null
  if (uniqueIds.some((id) => !/^[0-9a-fA-F]{24}$/.test(id))) {
    return 'Nhà cung cấp không hợp lệ.'
  }
  const found = await Vendor.countDocuments({ _id: { $in: uniqueIds } })
  if (found !== uniqueIds.length) {
    return 'Không tìm thấy nhà cung cấp của gói dịch vụ.'
  }
  return null
}

const findDuplicateCodeMessage = async (code, ignoreId = null) => {
  const normalized = normalizeCode(code)
  if (!normalized) return null
  const existing = await Service.findOne({
    code: normalized,
    ...(ignoreId ? { _id: { $ne: ignoreId } } : {}),
  })
    .select('name')
    .lean()
  return existing
    ? `Mã dịch vụ "${normalized}" đã được dùng cho loại dịch vụ "${existing.name}".`
    : null
}

const getPackageUsage = async () => {
  const rows = await Project.aggregate([
    // Dự án đã lưu trữ (xóa mềm) không còn được tính là đang dùng gói
    { $match: { archivedAt: null } },
    { $unwind: '$serviceItems' },
    {
      $match: {
        'serviceItems.packageId': { $ne: null },
        'serviceItems.status': { $in: IN_USE_ITEM_STATUSES },
      },
    },
    {
      $group: {
        _id: '$serviceItems.packageId',
        projects: { $addToSet: '$_id' },
      },
    },
    { $project: { projectCount: { $size: '$projects' } } },
  ])
  return new Map(rows.map((r) => [String(r._id), r.projectCount]))
}

// Số dự án (chưa lưu trữ) đang có gói này ở trạng thái đang dùng hoặc chờ thanh toán
const countProjectsUsingPackageForDeletion = (packageId) =>
  Project.countDocuments({
    archivedAt: null,
    serviceItems: {
      $elemMatch: {
        packageId: new mongoose.Types.ObjectId(packageId),
        status: { $in: DELETION_ITEM_STATUSES },
      },
    },
  })

const getPackageUsageForDeletion = async (session = null) => {
  const agg = Project.aggregate([
    { $match: { archivedAt: null } },
    { $unwind: '$serviceItems' },
    {
      $match: {
        'serviceItems.packageId': { $ne: null },
        'serviceItems.status': { $in: DELETION_ITEM_STATUSES },
      },
    },
    {
      $group: {
        _id: '$serviceItems.packageId',
        projects: { $addToSet: '$_id' },
      },
    },
    { $project: { projectCount: { $size: '$projects' } } },
  ])
  if (session) agg.session(session)
  const rows = await agg
  return new Map(rows.map((r) => [String(r._id), r.projectCount]))
}

const withUsage = (service, usage) => ({
  ...service,
  packages: (service.packages || []).map((pkg) => ({
    ...pkg,
    activeProjectCount: usage.get(String(pkg._id)) || 0,
  })),
})

const populateService = (query) => query.populate('packages.vendorId', VENDOR_FIELDS)

const createService = asyncHandler(async (req, res) => {
  const payload = pick(req.body, SERVICE_EDITABLE_FIELDS)
  if (Array.isArray(req.body?.packages)) {
    payload.packages = req.body.packages.map(sanitizePackage)
  }

  const codeMessage = await findDuplicateCodeMessage(payload.code)
  if (codeMessage) return fail(res, StatusCodes.CONFLICT, codeMessage)

  if (Array.isArray(payload.packages)) {
    const vendorError = await assertVendorsExist(payload.packages.map((p) => p.vendorId))
    if (vendorError) return fail(res, StatusCodes.BAD_REQUEST, vendorError)
    const seen = []
    for (const pkg of payload.packages) {
      const priceError = validatePackagePricing(pkg)
      if (priceError) return fail(res, StatusCodes.BAD_REQUEST, priceError)
      if (findDuplicatePackage(seen, pkg)) {
        return fail(
          res,
          StatusCodes.CONFLICT,
          duplicatePackageMessage(pkg, String(payload.name ?? '').trim())
        )
      }
      seen.push(pkg)
    }
  }

  const created = await Service.create(payload)
  const service = await populateService(Service.findById(created._id))
  await recordAuditLog({
    req,
    action: 'SERVICE_CREATE',
    targetType: 'Service',
    targetId: service._id,
    targetName: service.name,
    summary: `Tạo loại dịch vụ "${service.name}"`,
    details: { changes: getAuditChanges(null, service, SERVICE_AUDIT_FIELDS) },
  })
  return ok(res, service, StatusCodes.CREATED)
})

const getServices = asyncHandler(async (req, res) => {
  const [services, usage] = await Promise.all([
    populateService(Service.find()).sort({ createdAt: -1 }).lean(),
    getPackageUsage(),
  ])
  return ok(
    res,
    services.map((s) => withUsage(s, usage))
  )
})

const parseServiceIdsFilter = (raw) => {
  if (!raw) return []
  const parts = Array.isArray(raw) ? raw : String(raw).split(',')
  return parts.map((item) => String(item).trim()).filter(Boolean)
}

const getServicePackages = asyncHandler(async (req, res) => {
  const paging = parsePagination(req.query, { defaultPageSize: 20 })
  if (paging.error) return fail(res, StatusCodes.BAD_REQUEST, paging.error)

  const search = readSearchQuery(req.query.q)
  if (search.error) return fail(res, StatusCodes.BAD_REQUEST, search.error)

  const serviceIds = parseServiceIdsFilter(req.query.serviceIds)
  for (const id of serviceIds) {
    if (!mongoose.isValidObjectId(id)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Loại dịch vụ lọc không hợp lệ')
    }
  }

  const vendorId = getAsString(req.query.vendorId)
  if (vendorId && !mongoose.isValidObjectId(vendorId)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Nhà cung cấp lọc không hợp lệ')
  }

  const unitPeriod = getAsString(req.query.unitPeriod)
  if (unitPeriod && unitPeriod !== 'all' && !['MONTH', 'YEAR'].includes(unitPeriod)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Chu kỳ lọc không hợp lệ')
  }

  const serviceQuery = serviceIds.length > 0 ? { _id: { $in: serviceIds } } : {}
  const [services, usage] = await Promise.all([
    populateService(Service.find(serviceQuery)).sort({ createdAt: -1, _id: -1 }).lean(),
    getPackageUsage(),
  ])

  const regex = buildSearchRegex(search.value)
  const flattened = []

  for (const service of services) {
    const serviceInfo = {
      _id: service._id,
      name: service.name,
      code: service.code,
    }

    for (const pkg of service.packages || []) {
      if (!pkg?._id) continue
      const pkgVendorId = idString(pkg.vendorId)
      if (vendorId && pkgVendorId !== vendorId) continue
      if (unitPeriod && unitPeriod !== 'all' && pkg.unitPeriod !== unitPeriod) continue

      const vendorName =
        typeof pkg.vendorId === 'object' && pkg.vendorId !== null ? pkg.vendorId.name : ''
      if (
        regex &&
        !regex.test(pkg.packageName || '') &&
        !regex.test(vendorName || '') &&
        !regex.test(service.name || '') &&
        !regex.test(service.code || '')
      ) {
        continue
      }

      flattened.push({
        ...pkg,
        activeProjectCount: usage.get(String(pkg._id)) || 0,
        service: serviceInfo,
      })
    }
  }

  const total = flattened.length
  const data = paging.all
    ? flattened
    : flattened.slice(paging.skip, paging.skip + paging.pageSize)

  return okPaged(res, data, buildPaginationMeta(paging, total))
})

const updateService = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy loại dịch vụ')
  }

  const payload = pick(req.body, SERVICE_EDITABLE_FIELDS)
  if (Object.keys(payload).length === 0) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      'Vui lòng cung cấp thông tin cần cập nhật (gói dịch vụ được quản lý riêng)'
    )
  }

  const previous = await populateService(Service.findById(req.params.id))
  if (!previous) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy loại dịch vụ')
  }

  if (Object.hasOwn(payload, 'code')) {
    const codeMessage = await findDuplicateCodeMessage(payload.code, previous._id)
    if (codeMessage) return fail(res, StatusCodes.CONFLICT, codeMessage)
  }

  const service = await populateService(
    Service.findByIdAndUpdate(req.params.id, payload, {
      returnDocument: 'after',
      runValidators: true,
    })
  )
  if (!service) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy loại dịch vụ')
  }

  await recordAuditLog({
    req,
    action: 'SERVICE_UPDATE',
    targetType: 'Service',
    targetId: service._id,
    targetName: service.name,
    summary: `Cập nhật loại dịch vụ "${service.name}"`,
    details: {
      changes: getAuditChanges(
        previous,
        service,
        SERVICE_EDITABLE_FIELDS.filter((field) => Object.hasOwn(payload, field))
      ),
    },
  })
  return ok(res, service)
})

const deleteService = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy loại dịch vụ')
  }

  const service = await Service.findById(req.params.id)
  if (!service) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy loại dịch vụ')
  }

  // Không xóa khi còn dự án (kể cả đã lưu trữ) hoặc hóa đơn thêm gói chưa thu dùng loại dịch vụ này
  const [projectCount, pendingUsage] = await Promise.all([
    Project.countDocuments({ 'serviceItems.serviceId': service._id }),
    getPendingAddUsage(),
  ])
  const pendingCount = pendingUsage.serviceCounts.get(String(service._id)) || 0
  if (projectCount > 0 || pendingCount > 0) {
    const parts = [
      projectCount > 0 && `${projectCount} dự án`,
      pendingCount > 0 && `${pendingCount} hóa đơn thêm gói chờ thanh toán`,
    ].filter(Boolean)
    return fail(
      res,
      StatusCodes.CONFLICT,
      `Không thể xóa: loại dịch vụ đang được dùng trong ${parts.join(' và ')}.`
    )
  }

  await service.deleteOne()
  await Vendor.updateMany({ serviceIds: service._id }, { $pull: { serviceIds: service._id } })

  await recordAuditLog({
    req,
    action: 'SERVICE_DELETE',
    targetType: 'Service',
    targetId: service._id,
    targetName: service.name,
    summary: `Xóa loại dịch vụ "${service.name}"`,
    details: { changes: getAuditChanges(service, null, SERVICE_AUDIT_FIELDS) },
  })
  return okMessage(res, 'Đã xóa loại dịch vụ')
})

const addServicePackage = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy loại dịch vụ')
  }

  const service = await Service.findById(req.params.id)
  if (!service) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy loại dịch vụ')
  }

  const newPackage = sanitizePackage(req.body)
  const priceError = validatePackagePricing(newPackage)
  if (priceError) return fail(res, StatusCodes.BAD_REQUEST, priceError)
  const vendorError = await assertVendorsExist([newPackage.vendorId])
  if (vendorError) return fail(res, StatusCodes.BAD_REQUEST, vendorError)
  if (findDuplicatePackage(service.packages, newPackage)) {
    return fail(
      res,
      StatusCodes.CONFLICT,
      duplicatePackageMessage(newPackage, service.name)
    )
  }

  service.packages.push(newPackage)
  await service.save()
  const addedPackage = service.packages[service.packages.length - 1]
  await service.populate('packages.vendorId', VENDOR_FIELDS)
  await recordAuditLog({
    req,
    action: 'SERVICE_PACKAGE_ADD',
    targetType: 'Service',
    targetId: service._id,
    targetName: `${service.name} / ${addedPackage.packageName}`,
    summary: `Thêm gói dịch vụ "${addedPackage.packageName}"`,
    details: {
      packageId: addedPackage._id,
      serviceId: service._id,
      changes: getAuditChanges(null, addedPackage, PACKAGE_AUDIT_FIELDS),
    },
  })
  return ok(res, service, StatusCodes.CREATED)
})

const updateServicePackage = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy loại dịch vụ')
  }

  const service = await Service.findById(req.params.id)
  if (!service) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy loại dịch vụ')
  }

  const pkg = service.packages.id(req.params.packageId)
  if (!pkg) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy gói dịch vụ')
  }

  const payload = sanitizePackage(req.body)
  if (Object.keys(payload).length === 0) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng cung cấp thông tin cần cập nhật')
  }
  const priceError = validatePackagePricing(payload)
  if (priceError) return fail(res, StatusCodes.BAD_REQUEST, priceError)
  if (Object.hasOwn(payload, 'vendorId')) {
    const vendorError = await assertVendorsExist([payload.vendorId])
    if (vendorError) return fail(res, StatusCodes.BAD_REQUEST, vendorError)
  }

  if (Object.hasOwn(payload, 'vendorId') || Object.hasOwn(payload, 'packageName')) {
    const nextPackage = {
      vendorId: payload.vendorId ?? pkg.vendorId,
      packageName: payload.packageName ?? pkg.packageName,
    }
    if (findDuplicatePackage(service.packages, nextPackage, pkg._id)) {
      return fail(
        res,
        StatusCodes.CONFLICT,
        duplicatePackageMessage(nextPackage, service.name)
      )
    }
  }

  const beforePackage = pkg.toObject()
  pkg.set(payload)
  const changes = getAuditChanges(
    beforePackage,
    pkg,
    PACKAGE_AUDIT_FIELDS.filter((field) => Object.hasOwn(payload, field))
  )
  await service.save()
  await service.populate('packages.vendorId', VENDOR_FIELDS)
  await recordAuditLog({
    req,
    action: 'SERVICE_PACKAGE_UPDATE',
    targetType: 'Service',
    targetId: service._id,
    targetName: `${service.name} / ${pkg.packageName}`,
    summary: `Cập nhật gói dịch vụ "${pkg.packageName}"`,
    details: { packageId: pkg._id, serviceId: service._id, changes },
  })

  return ok(res, service)
})

const removeServicePackage = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy loại dịch vụ')
  }
  if (!mongoose.isValidObjectId(req.params.packageId)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy gói dịch vụ')
  }

  const service = await Service.findById(req.params.id)
  if (!service) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy loại dịch vụ')
  }

  const removedPackage = service.packages.id(req.params.packageId)
  if (!removedPackage) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy gói dịch vụ')
  }

  // Không xóa gói đang được dự án sử dụng (kể cả chờ thanh toán) hoặc hóa đơn thêm gói chưa thu
  const [usingCount, pendingUsage] = await Promise.all([
    countProjectsUsingPackageForDeletion(removedPackage._id),
    getPendingAddUsage(),
  ])
  const pendingCount = pendingUsage.pkgCounts.get(String(removedPackage._id)) || 0
  if (usingCount > 0 || pendingCount > 0) {
    const parts = [
      usingCount > 0 && `${usingCount} dự án`,
      pendingCount > 0 && `${pendingCount} hóa đơn thêm gói chờ thanh toán`,
    ].filter(Boolean)
    return fail(
      res,
      StatusCodes.CONFLICT,
      `Không thể xóa: gói "${removedPackage.packageName}" đang được dùng trong ${parts.join(' và ')}.`
    )
  }

  service.packages = service.packages.filter(
    (pkg) => pkg._id.toString() !== req.params.packageId
  )
  await service.save()
  await service.populate('packages.vendorId', VENDOR_FIELDS)
  await recordAuditLog({
    req,
    action: 'SERVICE_PACKAGE_REMOVE',
    targetType: 'Service',
    targetId: service._id,
    targetName: `${service.name} / ${removedPackage.packageName}`,
    summary: `Xóa gói dịch vụ "${removedPackage.packageName}"`,
    details: {
      packageId: removedPackage._id,
      serviceId: service._id,
      changes: getAuditChanges(removedPackage, null, PACKAGE_AUDIT_FIELDS),
    },
  })
  return ok(res, service)
})

const bulkRemoveServicePackages = asyncHandler(async (req, res) => {
  const rawItems = req.body?.items
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng chọn ít nhất một gói dịch vụ để xóa')
  }

  const seen = new Set()
  const items = []
  for (const raw of rawItems) {
    const serviceId = String(raw?.serviceId ?? '').trim()
    const packageId = String(raw?.packageId ?? '').trim()
    if (!serviceId || !packageId) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Danh sách gói dịch vụ không hợp lệ')
    }
    const key = `${serviceId}:${packageId}`
    if (!seen.has(key)) {
      seen.add(key)
      items.push({ serviceId, packageId, key })
    }
  }

  if (items.length > MAX_BULK_ITEMS) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      `Chỉ có thể xóa tối đa ${MAX_BULK_ITEMS} gói dịch vụ mỗi lượt`
    )
  }

  const validServiceIds = [
    ...new Set(items.filter((i) => mongoose.isValidObjectId(i.serviceId)).map((i) => i.serviceId)),
  ]
  let deletedIds = []
  let failed = []

  await mongoose.connection.transaction(async (session) => {
    const txDeletedIds = []
    const txFailed = []
    const txRemovedByService = new Map()

    // Truy vấn tuần tự trên cùng session trong transaction (không dùng Promise.all song song)
    const services =
      validServiceIds.length > 0
        ? await Service.find({ _id: { $in: validServiceIds } }).session(session)
        : []
    const usage = await getPackageUsageForDeletion(session)
    const pendingUsage = await getPendingAddUsage(session)

    const serviceMap = new Map(services.map((s) => [String(s._id), s]))

    for (const item of items) {
      if (!mongoose.isValidObjectId(item.serviceId) || !mongoose.isValidObjectId(item.packageId)) {
        txFailed.push({
          id: item.packageId,
          name: item.packageId,
          reason: 'Không tìm thấy gói dịch vụ',
        })
        continue
      }

      const service = serviceMap.get(item.serviceId)
      if (!service) {
        txFailed.push({
          id: item.packageId,
          name: item.packageId,
          reason: 'Không tìm thấy loại dịch vụ',
        })
        continue
      }

      const pkg = service.packages.id(item.packageId)
      if (!pkg) {
        txFailed.push({
          id: item.packageId,
          name: item.packageId,
          reason: 'Không tìm thấy gói dịch vụ',
        })
        continue
      }

      const usingCount = usage.get(String(pkg._id)) || 0
      const pendingCount = pendingUsage.pkgCounts.get(String(pkg._id)) || 0
      if (usingCount > 0 || pendingCount > 0) {
        const parts = [
          usingCount > 0 && `${usingCount} dự án`,
          pendingCount > 0 && `${pendingCount} hóa đơn thêm gói chờ thanh toán`,
        ].filter(Boolean)
        txFailed.push({
          id: String(pkg._id),
          name: pkg.packageName,
          reason: `Gói "${pkg.packageName}" đang được dùng trong ${parts.join(' và ')}`,
        })
        continue
      }

      const removedSnapshot = pkg.toObject()
      service.packages.pull({ _id: pkg._id })
      txDeletedIds.push(String(pkg._id))
      if (!txRemovedByService.has(item.serviceId)) {
        txRemovedByService.set(item.serviceId, { service, removedPackages: [] })
      }
      txRemovedByService.get(item.serviceId).removedPackages.push(removedSnapshot)
    }

    for (const { service, removedPackages } of txRemovedByService.values()) {
      await service.save({ session })
      for (const removedPackage of removedPackages) {
        await recordAuditLog({
          req,
          session,
          action: 'SERVICE_PACKAGE_REMOVE',
          targetType: 'Service',
          targetId: service._id,
          targetName: `${service.name} / ${removedPackage.packageName}`,
          summary: `Xóa gói dịch vụ "${removedPackage.packageName}"`,
          details: {
            packageId: removedPackage._id,
            serviceId: service._id,
            changes: getAuditChanges(removedPackage, null, PACKAGE_AUDIT_FIELDS),
          },
        })
      }
    }

    deletedIds = txDeletedIds
    failed = txFailed
  })

  return respondBulkDelete(res, {
    deletedIds,
    failed,
    entityLabel: 'gói dịch vụ',
  })
})

export {
  createService,
  getServices,
  getServicePackages,
  updateService,
  deleteService,
  addServicePackage,
  updateServicePackage,
  removeServicePackage,
  bulkRemoveServicePackages,
}