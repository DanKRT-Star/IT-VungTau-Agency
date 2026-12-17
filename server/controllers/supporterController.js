import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Supporter from '#models/Supporter.js'
import Vendor from '#models/Vendor.js'
import { fail, ok, okMessage } from '#utils/response.js'
import { pick } from '#utils/pick.js'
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

const SUPPORTER_AUDIT_FIELDS = ['fullName', 'phone', 'email', 'note']
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Email không bắt buộc: để trống thì bỏ qua, có nhập thì phải đúng định dạng
const validateOptionalEmail = (payload) => {
  if (!Object.hasOwn(payload, 'email')) return null
  if (payload.email == null || payload.email === '') {
    payload.email = ''
    return null
  }
  if (typeof payload.email !== 'string' || !EMAIL_PATTERN.test(payload.email.trim())) {
    return 'Email không hợp lệ'
  }
  return null
}

const createSupporter = asyncHandler(async (req, res) => {
  const payload = pick(req.body, SUPPORTER_AUDIT_FIELDS)
  const emailError = validateOptionalEmail(payload)
  if (emailError) return fail(res, StatusCodes.BAD_REQUEST, emailError)

  const supporter = await Supporter.create(payload)
  await recordAuditLog({
    req,
    action: 'SUPPORTER_CREATE',
    targetType: 'Supporter',
    targetId: supporter._id,
    targetName: supporter.fullName,
    summary: `Tạo người hỗ trợ "${supporter.fullName}"`,
    details: { changes: getAuditChanges(null, supporter, SUPPORTER_AUDIT_FIELDS) },
  })
  return ok(res, supporter, StatusCodes.CREATED)
})

const getSupporters = asyncHandler(async (req, res) => {
  const paging = parsePagination(req.query, { defaultPageSize: 20 })
  if (paging.error) return fail(res, StatusCodes.BAD_REQUEST, paging.error)

  const search = readSearchQuery(req.query.q)
  if (search.error) return fail(res, StatusCodes.BAD_REQUEST, search.error)

  const conditions = []

  const assignment = getAsString(req.query.assignment)
  if (assignment && assignment !== 'all') {
    if (!['assigned', 'unassigned'].includes(assignment)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Bộ lọc phân công không hợp lệ')
    }
    const assignedIds = await Vendor.distinct('supporterId', { supporterId: { $ne: null } })
    conditions.push(
      assignment === 'assigned' ? { _id: { $in: assignedIds } } : { _id: { $nin: assignedIds } }
    )
  }

  const regex = buildSearchRegex(search.value)
  if (regex) {
    const matchingVendors = await Vendor.find({
      name: regex,
      supporterId: { $ne: null },
    })
      .select('supporterId')
      .lean()

    const orConditions = [
      { fullName: regex },
      { phone: regex },
      { email: regex },
      { note: regex },
    ]
    if (matchingVendors.length > 0) {
      orConditions.push({ _id: { $in: matchingVendors.map((v) => v.supporterId) } })
    }
    conditions.push({ $or: orConditions })
  }

  const filter = conditions.length > 0 ? { $and: conditions } : {}
  const listQuery = Supporter.find(filter).sort({ createdAt: -1, _id: -1 })
  if (!paging.all) listQuery.skip(paging.skip).limit(paging.pageSize)

  const [supporters, total] = await Promise.all([
    listQuery.lean(),
    Supporter.countDocuments(filter),
  ])

  const supporterIds = supporters.map((s) => s._id)
  const relatedVendors =
    supporterIds.length > 0
      ? await Vendor.find({ supporterId: { $in: supporterIds } })
          .select('_id name supporterId')
          .sort({ name: 1 })
          .lean()
      : []

  const vendorsBySupporter = new Map()
  for (const vendor of relatedVendors) {
    const key = String(vendor.supporterId)
    if (!vendorsBySupporter.has(key)) vendorsBySupporter.set(key, [])
    vendorsBySupporter.get(key).push({ _id: vendor._id, name: vendor.name })
  }

  const data = supporters.map((s) => ({
    ...s,
    vendors: vendorsBySupporter.get(String(s._id)) || [],
  }))

  return res.status(StatusCodes.OK).json({
    success: true,
    data,
    pagination: buildPaginationMeta(paging, total),
  })
})

const updateSupporter = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy người hỗ trợ')
  }

  const payload = pick(req.body, SUPPORTER_AUDIT_FIELDS)
  if (Object.keys(payload).length === 0) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng cung cấp thông tin cần cập nhật')
  }

  const emailError = validateOptionalEmail(payload)
  if (emailError) return fail(res, StatusCodes.BAD_REQUEST, emailError)

  const previous = await Supporter.findById(req.params.id)
  if (!previous) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy người hỗ trợ')
  }

  const supporter = await Supporter.findByIdAndUpdate(req.params.id, payload, {
    returnDocument: 'after',
    runValidators: true,
  })
  if (!supporter) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy người hỗ trợ')
  }

  await recordAuditLog({
    req,
    action: 'SUPPORTER_UPDATE',
    targetType: 'Supporter',
    targetId: supporter._id,
    targetName: supporter.fullName,
    summary: `Cập nhật người hỗ trợ "${supporter.fullName}"`,
    details: {
      changes: getAuditChanges(
        previous,
        supporter,
        SUPPORTER_AUDIT_FIELDS.filter((field) => Object.hasOwn(payload, field))
      ),
    },
  })
  return ok(res, supporter)
})

const deleteSupporter = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy người hỗ trợ')
  }

  const supporter = await Supporter.findById(req.params.id)
  if (!supporter) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy người hỗ trợ')
  }

  // Không xóa khi còn nhà cung cấp đang gắn với người này
  const vendorCount = await Vendor.countDocuments({ supporterId: supporter._id })
  if (vendorCount > 0) {
    return fail(
      res,
      StatusCodes.CONFLICT,
      `Không thể xóa: người hỗ trợ đang phụ trách ${vendorCount} nhà cung cấp. Hãy đổi người hỗ trợ của các nhà cung cấp này trước.`
    )
  }

  await supporter.deleteOne()
  await recordAuditLog({
    req,
    action: 'SUPPORTER_DELETE',
    targetType: 'Supporter',
    targetId: supporter._id,
    targetName: supporter.fullName,
    summary: `Xóa người hỗ trợ "${supporter.fullName}"`,
    details: { changes: getAuditChanges(supporter, null, SUPPORTER_AUDIT_FIELDS) },
  })
  return okMessage(res, 'Đã xóa người hỗ trợ')
})

const bulkDeleteSupporters = asyncHandler(async (req, res) => {
  const parsed = parseBulkIds(req.body?.ids)
  if (parsed.error) return fail(res, StatusCodes.BAD_REQUEST, parsed.error)

  const { validIds, invalidFailures } = partitionObjectIds(
    parsed.ids,
    'Không tìm thấy người hỗ trợ'
  )
  const objectIds = validIds.map((id) => new mongoose.Types.ObjectId(id))

  const [supporters, vendorCounts] =
    objectIds.length > 0
      ? await Promise.all([
          Supporter.find({ _id: { $in: objectIds } }),
          Vendor.aggregate([
            { $match: { supporterId: { $in: objectIds } } },
            { $group: { _id: '$supporterId', count: { $sum: 1 } } },
          ]),
        ])
      : [[], []]

  const supporterMap = new Map(supporters.map((s) => [String(s._id), s]))
  const vendorCountMap = new Map(vendorCounts.map((r) => [String(r._id), r.count]))

  const deletable = []
  const failed = [...invalidFailures]

  for (const id of validIds) {
    const supporter = supporterMap.get(id)
    if (!supporter) {
      failed.push({ id, name: id, reason: 'Không tìm thấy người hỗ trợ' })
      continue
    }
    const vendorCount = vendorCountMap.get(id) || 0
    if (vendorCount > 0) {
      failed.push({
        id,
        name: supporter.fullName,
        reason: `${supporter.fullName}: đang phụ trách ${vendorCount} nhà cung cấp`,
      })
      continue
    }
    deletable.push(supporter)
  }

  const deletedIds = deletable.map((s) => String(s._id))
  if (deletable.length > 0) {
    await Supporter.deleteMany({ _id: { $in: deletable.map((s) => s._id) } })
    for (const supporter of deletable) {
      await recordAuditLog({
        req,
        action: 'SUPPORTER_DELETE',
        targetType: 'Supporter',
        targetId: supporter._id,
        targetName: supporter.fullName,
        summary: `Xóa người hỗ trợ "${supporter.fullName}"`,
        details: { changes: getAuditChanges(supporter, null, SUPPORTER_AUDIT_FIELDS) },
      })
    }
  }

  return respondBulkDelete(res, {
    deletedIds,
    failed,
    entityLabel: 'người hỗ trợ',
  })
})

export {
  createSupporter,
  getSupporters,
  updateSupporter,
  deleteSupporter,
  bulkDeleteSupporters,
}