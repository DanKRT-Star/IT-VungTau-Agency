import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Vendor from '#models/Vendor.js'
import Supporter, { SUPPORTER_ROLES } from '#models/Supporter.js'
import Service from '#models/Service.js'
import Project from '#models/Project.js'
import Invoice from '#models/Invoice.js'
import { fail, ok, okPaged, okMessage } from '#utils/response.js'
import { pick } from '#utils/pick.js'
import { toIdList } from '#domain/supportStaff.js'
import { getAuditChanges, recordAuditLog } from '#utils/auditLogger.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { parseBulkIds, partitionObjectIds, respondBulkDelete } from '#utils/bulkDelete.js'
import {
  buildPaginationMeta,
  buildSearchRegex,
  getAsString,
  parsePagination,
  readSearchQuery,
} from '#utils/pagination.js'

const VENDOR_AUDIT_FIELDS = ['name', 'taxCode', 'address', 'supporterIds', 'serviceIds']

const populateVendor = (query) =>
  query.populate('supporterIds', 'role fullName phone email').populate('serviceIds', 'name code')

const SUPPORTERS_MESSAGE =
  'Nhà cung cấp cần đúng 2 người hỗ trợ: 1 PM và 1 nhân viên kinh doanh (phía nhà cung cấp).'
const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/

// Trả về { error } hoặc { ids }
const validateSupporterIds = async (input) => {
  const list = toIdList(input)
  if (!Array.isArray(list) || list.length !== SUPPORTER_ROLES.length) {
    return { error: SUPPORTERS_MESSAGE }
  }
  const ids = list.map(String)
  if (!ids.every((id) => OBJECT_ID_PATTERN.test(id))) {
    return { error: 'Người hỗ trợ không hợp lệ' }
  }
  if (new Set(ids).size !== ids.length) return { error: SUPPORTERS_MESSAGE }

  const supporters = await Supporter.find({ _id: { $in: ids } }).select('role').lean()
  if (supporters.length !== ids.length) return { error: 'Không tìm thấy người hỗ trợ' }
  const roles = supporters.map((s) => s.role).sort()
  if (roles.join('|') !== [...SUPPORTER_ROLES].sort().join('|')) {
    return { error: SUPPORTERS_MESSAGE }
  }
  return { ids }
}

// Mã số thuế xác định một doanh nghiệp nên không được trùng giữa các nhà cung cấp
const findDuplicateTaxCodeMessage = async (taxCode, ignoreId = null) => {
  const normalized =
    taxCode === undefined || taxCode === null ? '' : String(taxCode).trim()
  if (!normalized) return null
  const existing = await Vendor.findOne({
    taxCode: normalized,
    ...(ignoreId ? { _id: { $ne: ignoreId } } : {}),
  })
    .select('name')
    .lean()
  return existing ? `Mã số thuế đã được dùng cho nhà cung cấp "${existing.name}".` : null
}

const createVendor = asyncHandler(async (req, res) => {
  const payload = pick(req.body, VENDOR_AUDIT_FIELDS)
  const supporters = await validateSupporterIds(payload.supporterIds)
  if (supporters.error) return fail(res, StatusCodes.BAD_REQUEST, supporters.error)
  payload.supporterIds = supporters.ids

  const duplicateMessage = await findDuplicateTaxCodeMessage(payload.taxCode)
  if (duplicateMessage) return fail(res, StatusCodes.CONFLICT, duplicateMessage)

  const created = await Vendor.create(payload)
  const vendor = await populateVendor(Vendor.findById(created._id))
  await recordAuditLog({
    req,
    action: 'VENDOR_CREATE',
    targetType: 'Vendor',
    targetId: vendor._id,
    targetName: vendor.name,
    summary: `Tạo nhà cung cấp "${vendor.name}"`,
    details: {
      changes: getAuditChanges(null, vendor, VENDOR_AUDIT_FIELDS),
    },
  })
  return ok(res, vendor, StatusCodes.CREATED)
})

const getVendors = asyncHandler(async (req, res) => {
  const paging = parsePagination(req.query, { defaultPageSize: 20 })
  if (paging.error) return fail(res, StatusCodes.BAD_REQUEST, paging.error)

  const search = readSearchQuery(req.query.q)
  if (search.error) return fail(res, StatusCodes.BAD_REQUEST, search.error)

  const conditions = []

  const assignment = getAsString(req.query.assignment)
  if (assignment && assignment !== 'all') {
    if (assignment === 'assigned') {
      conditions.push({ 'supporterIds.0': { $exists: true } })
    } else if (assignment === 'unassigned') {
      conditions.push({
        $or: [{ supporterIds: { $exists: false } }, { supporterIds: { $size: 0 } }],
      })
    } else {
      return fail(res, StatusCodes.BAD_REQUEST, 'Bộ lọc phân công không hợp lệ')
    }
  }

  const regex = buildSearchRegex(search.value)
  if (regex) {
    const matchingSupporters = await Supporter.find({
      $or: [{ fullName: regex }, { phone: regex }],
    })
      .select('_id')
      .lean()

    const orConditions = [{ name: regex }, { taxCode: regex }, { address: regex }]
    if (matchingSupporters.length > 0) {
      orConditions.push({ supporterIds: { $in: matchingSupporters.map((s) => s._id) } })
    }
    conditions.push({ $or: orConditions })
  }

  const filter = conditions.length > 0 ? { $and: conditions } : {}
  const listQuery = populateVendor(Vendor.find(filter)).sort({ createdAt: -1, _id: -1 })
  if (!paging.all) listQuery.skip(paging.skip).limit(paging.pageSize)

  const [vendors, total] = await Promise.all([
    listQuery.lean(),
    Vendor.countDocuments(filter),
  ])

  return okPaged(res, vendors, buildPaginationMeta(paging, total))
})

const getVendorById = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy nhà cung cấp')
  }
  const vendor = await populateVendor(Vendor.findById(req.params.id))
  if (!vendor) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy nhà cung cấp')
  }
  return ok(res, vendor)
})

const updateVendor = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy nhà cung cấp')
  }

  const payload = pick(req.body, VENDOR_AUDIT_FIELDS)
  if (Object.keys(payload).length === 0) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng cung cấp thông tin cần cập nhật')
  }

  const previous = await populateVendor(Vendor.findById(req.params.id))
  if (!previous) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy nhà cung cấp')
  }

  if (Object.hasOwn(payload, 'supporterIds')) {
    const supporters = await validateSupporterIds(payload.supporterIds)
    if (supporters.error) return fail(res, StatusCodes.BAD_REQUEST, supporters.error)
    payload.supporterIds = supporters.ids
  }

  if (Object.hasOwn(payload, 'taxCode')) {
    const duplicateMessage = await findDuplicateTaxCodeMessage(payload.taxCode, previous._id)
    if (duplicateMessage) return fail(res, StatusCodes.CONFLICT, duplicateMessage)
  }

  const vendor = await populateVendor(
    Vendor.findByIdAndUpdate(req.params.id, payload, {
      returnDocument: 'after',
      runValidators: true,
    })
  )
  if (!vendor) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy nhà cung cấp')
  }

  await recordAuditLog({
    req,
    action: 'VENDOR_UPDATE',
    targetType: 'Vendor',
    targetId: vendor._id,
    targetName: vendor.name,
    summary: `Cập nhật nhà cung cấp "${vendor.name}"`,
    details: {
      changes: getAuditChanges(
        previous,
        vendor,
        VENDOR_AUDIT_FIELDS.filter((field) => Object.hasOwn(payload, field))
      ),
    },
  })
  return ok(res, vendor)
})

const getPendingAddVendorCounts = async () => {
  const invoices = await Invoice.find({
    paymentStatus: { $in: ['DRAFT', 'UNPAID'] },
    appliedAt: null,
    'pendingAction.type': 'SERVICE_ADD',
  })
    .select('pendingAction.items')
    .lean()
  const counts = new Map()
  for (const inv of invoices) {
    const seen = new Set()
    for (const entry of inv.pendingAction?.items || []) {
      const vid = String(entry?.vendorId || '')
      if (vid && !seen.has(vid)) {
        seen.add(vid)
        counts.set(vid, (counts.get(vid) || 0) + 1)
      }
    }
  }
  return counts
}

const deleteVendor = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy nhà cung cấp')
  }

  const vendor = await Vendor.findById(req.params.id)
  if (!vendor) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy nhà cung cấp')
  }

  // Không xóa khi còn gói dịch vụ, dự án (kể cả đã lưu trữ), hoặc hóa đơn thêm gói chưa thu tham chiếu tới nhà cung cấp này
  const [packageServiceCount, projectCount, pendingVendorCounts] = await Promise.all([
    Service.countDocuments({ 'packages.vendorId': vendor._id }),
    Project.countDocuments({ 'serviceItems.vendorId': vendor._id }),
    getPendingAddVendorCounts(),
  ])
  const pendingCount = pendingVendorCounts.get(String(vendor._id)) || 0
  if (packageServiceCount > 0 || projectCount > 0 || pendingCount > 0) {
    const usedBy = [
      packageServiceCount > 0 && `${packageServiceCount} loại dịch vụ có gói của nhà cung cấp này`,
      projectCount > 0 && `${projectCount} dự án`,
      pendingCount > 0 && `${pendingCount} hóa đơn thêm gói chờ thanh toán`,
    ].filter(Boolean)
    return fail(
      res,
      StatusCodes.CONFLICT,
      `Không thể xóa: nhà cung cấp đang được dùng bởi ${usedBy.join(' và ')}.`
    )
  }

  await vendor.deleteOne()
  await recordAuditLog({
    req,
    action: 'VENDOR_DELETE',
    targetType: 'Vendor',
    targetId: vendor._id,
    targetName: vendor.name,
    summary: `Xóa nhà cung cấp "${vendor.name}"`,
    details: { changes: getAuditChanges(vendor, null, VENDOR_AUDIT_FIELDS) },
  })
  return okMessage(res, 'Đã xóa nhà cung cấp')
})

const bulkDeleteVendors = asyncHandler(async (req, res) => {
  const parsed = parseBulkIds(req.body?.ids)
  if (parsed.error) return fail(res, StatusCodes.BAD_REQUEST, parsed.error)

  const { validIds, invalidFailures } = partitionObjectIds(
    parsed.ids,
    'Không tìm thấy nhà cung cấp'
  )
  const objectIds = validIds.map((id) => new mongoose.Types.ObjectId(id))

  const [vendors, serviceCounts, projectCounts, pendingVendorCounts] =
    objectIds.length > 0
      ? await Promise.all([
          Vendor.find({ _id: { $in: objectIds } }),
          Service.aggregate([
            { $unwind: '$packages' },
            { $match: { 'packages.vendorId': { $in: objectIds } } },
            { $group: { _id: { vendorId: '$packages.vendorId', serviceId: '$_id' } } },
            { $group: { _id: '$_id.vendorId', count: { $sum: 1 } } },
          ]),
          Project.aggregate([
            { $unwind: '$serviceItems' },
            { $match: { 'serviceItems.vendorId': { $in: objectIds } } },
            { $group: { _id: { vendorId: '$serviceItems.vendorId', projectId: '$_id' } } },
            { $group: { _id: '$_id.vendorId', count: { $sum: 1 } } },
          ]),
          getPendingAddVendorCounts(),
        ])
      : [[], [], [], new Map()]

  const vendorMap = new Map(vendors.map((v) => [String(v._id), v]))
  const serviceCountMap = new Map(serviceCounts.map((r) => [String(r._id), r.count]))
  const projectCountMap = new Map(projectCounts.map((r) => [String(r._id), r.count]))

  const deletable = []
  const failed = [...invalidFailures]

  for (const id of validIds) {
    const vendor = vendorMap.get(id)
    if (!vendor) {
      failed.push({ id, name: id, reason: 'Không tìm thấy nhà cung cấp' })
      continue
    }
    const packageServiceCount = serviceCountMap.get(id) || 0
    const projectCount = projectCountMap.get(id) || 0
    const pendingCount = pendingVendorCounts.get(id) || 0
    if (packageServiceCount > 0 || projectCount > 0 || pendingCount > 0) {
      const usedBy = [
        packageServiceCount > 0 && `${packageServiceCount} loại dịch vụ có gói của nhà cung cấp này`,
        projectCount > 0 && `${projectCount} dự án`,
        pendingCount > 0 && `${pendingCount} hóa đơn thêm gói chờ thanh toán`,
      ].filter(Boolean)
      failed.push({
        id,
        name: vendor.name,
        reason: `${vendor.name}: đang được dùng bởi ${usedBy.join(' và ')}`,
      })
      continue
    }
    deletable.push(vendor)
  }

  const deletedIds = deletable.map((v) => String(v._id))
  if (deletable.length > 0) {
    await Vendor.deleteMany({ _id: { $in: deletable.map((v) => v._id) } })
    for (const vendor of deletable) {
      await recordAuditLog({
        req,
        action: 'VENDOR_DELETE',
        targetType: 'Vendor',
        targetId: vendor._id,
        targetName: vendor.name,
        summary: `Xóa nhà cung cấp "${vendor.name}"`,
        details: { changes: getAuditChanges(vendor, null, VENDOR_AUDIT_FIELDS) },
      })
    }
  }

  return respondBulkDelete(res, {
    deletedIds,
    failed,
    entityLabel: 'nhà cung cấp',
  })
})

export {
  createVendor,
  getVendors,
  getVendorById,
  updateVendor,
  deleteVendor,
  bulkDeleteVendors,
}