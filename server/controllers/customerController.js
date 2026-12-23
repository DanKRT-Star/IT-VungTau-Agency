import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Customer from '#models/Customer.js'
import Invoice from '#models/Invoice.js'
import InvoiceAdjustment from '#models/InvoiceAdjustment.js'
import Project from '#models/Project.js'
import User from '#models/User.js'
import { hasPermission } from '#utils/permissions.js'
import { getCustomerScope } from '#utils/customerAccess.js'
import { getAuditChanges, recordAuditLog } from '#utils/auditLogger.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { parseBulkIds, partitionObjectIds, respondBulkDelete } from '#utils/bulkDelete.js'
import { fail, ok, okPaged, okMessage } from '#utils/response.js'
import {
  SUPPORT_STAFF_ROLES,
  sameIdSet,
  toIdList,
  validateSupportStaff,
} from '#utils/supportStaff.js'
import {
  buildPaginationMeta,
  buildSearchRegex,
  getAsString,
  parsePagination,
  readSearchQuery,
} from '#utils/pagination.js'

const CUSTOMER_AUDIT_FIELDS = [
  'customerType',
  'fullName',
  'phone',
  'email',
  'address',
  'cccd',
  'taxCode',
  'representativeName',
  'representativePhone',
]

// Nhân viên phụ trách (1 PM + 1 kinh doanh), không nằm trong CUSTOMER_AUDIT_FIELDS vì là mảng id:
// ghi riêng vào details.supportStaff của audit log
const SUPPORT_FIELD = 'supportStaffIds'
const SUPPORT_POPULATE = 'displayName username role phone email'

const canViewAllCustomers = (req) => hasPermission(req.user, 'customer.view_all')

// Người có customer.view_all (admin) thấy mọi khách hàng; còn lại chỉ thấy khách hàng mình được gán phụ trách
const visibilityScope = (req) => getCustomerScope(req.user)

const pickCustomerPayload = (body) => {
  const payload = Object.fromEntries(
    Object.entries(body || {}).filter(([key]) => CUSTOMER_AUDIT_FIELDS.includes(key))
  )
  if (Object.hasOwn(body || {}, SUPPORT_FIELD)) payload[SUPPORT_FIELD] = toIdList(body[SUPPORT_FIELD])
  return payload
}

// CCCD (cá nhân) và mã số thuế (doanh nghiệp) xác định một khách hàng nên không được trùng
const findDuplicateCustomerMessage = async (customer) => {
  const rule =
    customer.customerType === 'business'
      ? { field: 'taxCode', label: 'Mã số thuế' }
      : { field: 'cccd', label: 'Số CCCD' }
  const value = customer[rule.field]
  if (typeof value !== 'string' || !value.trim()) return null

  const existing = await Customer.findOne({
    [rule.field]: value.trim(),
    _id: { $ne: customer._id },
  })
    .select('fullName')
    .lean()

  return existing ? `${rule.label} đã được dùng cho khách hàng "${existing.fullName}".` : null
}

const createCustomer = asyncHandler(async (req, res) => {
  const payload = pickCustomerPayload(req.body)

  const support = await validateSupportStaff(payload[SUPPORT_FIELD])
  if (support.error) return fail(res, StatusCodes.BAD_REQUEST, support.error)
  // Người tạo (không phải admin) phải nằm trong danh sách phụ trách, nếu không sẽ không còn thấy khách hàng vừa tạo
  if (!canViewAllCustomers(req) && !support.ids.includes(String(req.user._id))) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      'Bạn phải là PM hoặc nhân viên kinh doanh phụ trách khách hàng mới tạo.'
    )
  }
  payload[SUPPORT_FIELD] = support.ids

  const customer = new Customer(payload)
  const duplicateMessage = await findDuplicateCustomerMessage(customer)
  if (duplicateMessage) {
    return fail(res, StatusCodes.CONFLICT, duplicateMessage)
  }

  await customer.save()
  await recordAuditLog({
    req,
    action: 'CUSTOMER_CREATE',
    targetType: 'Customer',
    targetId: customer._id,
    targetName: customer.fullName,
    summary: `Tạo khách hàng "${customer.fullName}"`,
    details: {
      changes: getAuditChanges(null, customer, CUSTOMER_AUDIT_FIELDS),
      supportStaff: support.users.map((u) => ({ _id: u._id, displayName: u.displayName, role: u.role })),
    },
  })
  await customer.populate(SUPPORT_FIELD, SUPPORT_POPULATE)
  return ok(res, customer, StatusCodes.CREATED)
})

const getCustomers = asyncHandler(async (req, res) => {
  const paging = parsePagination(req.query, { defaultPageSize: 20 })
  if (paging.error) return fail(res, StatusCodes.BAD_REQUEST, paging.error)

  const search = readSearchQuery(req.query.q)
  if (search.error) return fail(res, StatusCodes.BAD_REQUEST, search.error)

  const conditions = []
  if (!canViewAllCustomers(req)) conditions.push(visibilityScope(req))

  const customerType = getAsString(req.query.customerType)
  if (customerType && customerType !== 'all') {
    if (!['individual', 'business'].includes(customerType)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Loại khách hàng không hợp lệ')
    }
    if (customerType === 'individual') {
      conditions.push({
        $or: [
          { customerType: 'individual' },
          { customerType: { $exists: false } },
          { customerType: null },
        ],
      })
    } else {
      conditions.push({ customerType: 'business' })
    }
  }

  const addressStatus = getAsString(req.query.addressStatus)
  if (addressStatus && addressStatus !== 'all') {
    if (addressStatus === 'has-address') {
      conditions.push({ address: { $exists: true, $nin: [null, ''], $regex: /\S/ } })
    } else if (addressStatus === 'no-address') {
      conditions.push({
        $or: [{ address: { $exists: false } }, { address: null }, { address: /^\s*$/ }],
      })
    } else {
      return fail(res, StatusCodes.BAD_REQUEST, 'Bộ lọc địa chỉ không hợp lệ')
    }
  }

  const regex = buildSearchRegex(search.value)
  if (regex) {
    conditions.push({
      $or: [
        { fullName: regex },
        { phone: regex },
        { email: regex },
        { address: regex },
        { cccd: regex },
        { taxCode: regex },
        { representativeName: regex },
        { representativePhone: regex },
      ],
    })
  }

  const filter = conditions.length > 0 ? { $and: conditions } : {}
  const listQuery = Customer.find(filter)
    .populate(SUPPORT_FIELD, SUPPORT_POPULATE)
    .sort({ createdAt: -1, _id: -1 })
  if (!paging.all) listQuery.skip(paging.skip).limit(paging.pageSize)

  const [customers, total] = await Promise.all([
    listQuery.lean(),
    Customer.countDocuments(filter),
  ])

  return okPaged(res, customers, buildPaginationMeta(paging, total))
})

// Danh sách nhân viên có thể phụ trách khách hàng, tách sẵn theo vai trò (PM / kinh doanh).
// Không đi qua /auth/users (chỉ admin + pm) nên nhân viên kinh doanh vẫn chọn được người phụ trách khi tạo khách hàng.
// Chỉ trả thông tin tối thiểu để chọn, không có email / tên đăng nhập.
const getSupportStaffOptions = asyncHandler(async (req, res) => {
  const users = await User.find({ role: { $in: SUPPORT_STAFF_ROLES }, isActive: true })
    .select('_id displayName role phone')
    .sort({ displayName: 1 })
    .lean()
  return ok(res, {
    pm: users.filter((u) => u.role === 'pm'),
    sales: users.filter((u) => u.role === 'sales'),
  })
})

const getCustomerById = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng')
  }
  // Không thuộc phạm vi phụ trách thì trả 404 (không lộ việc khách hàng có tồn tại hay không)
  const customer = await Customer.findOne({
    _id: req.params.id,
    ...visibilityScope(req),
  }).populate(SUPPORT_FIELD, SUPPORT_POPULATE)
  if (!customer) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng')
  }
  return ok(res, customer)
})

const INVOICE_CUSTOMER_FIELDS = ['fullName', 'phone', 'email', 'address']

export const hasInvoiceCustomerFieldsChanged = (previous, next) =>
  INVOICE_CUSTOMER_FIELDS.some(
    (field) => String(previous?.[field] ?? '') !== String(next?.[field] ?? '')
  )

export const applyCustomerSnapshotToInvoice = (invoice, customer) => {
  invoice.customerName = customer.fullName
  invoice.customerPhone = customer.phone || ''
  invoice.customerEmail = customer.email || ''
  invoice.customerAddress = customer.address || ''
  if (invoice.$locals) invoice.$locals.allowProjectCorrection = true
  return invoice
}

// Phiếu điều chỉnh tăng tiền mà chưa thu. $ne 'PAID' để tính cả phiếu cũ chưa có paymentStatus.
const UNPAID_ADJUSTMENT = { paymentStatus: { $ne: 'PAID' }, 'delta.total': { $gt: 0 } }

export const getDeleteCustomerBlockReason = ({
  projectCount = 0,
  unpaidInvoiceCount = 0,
  unpaidAdjustmentCount = 0,
}) => {
  if (projectCount > 0) {
    return `Không thể xóa: khách hàng đang có ${projectCount} dự án. Hãy xóa hoặc chuyển các dự án này trước.`
  }
  if (unpaidInvoiceCount > 0) {
    return `Không thể xóa: khách hàng đang có ${unpaidInvoiceCount} hóa đơn chưa thanh toán.`
  }
  if (unpaidAdjustmentCount > 0) {
    return `Không thể xóa: khách hàng đang có ${unpaidAdjustmentCount} phiếu điều chỉnh chưa thu.`
  }
  return null
}

const updateCustomer = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng')
  }
  const customer = await Customer.findOne({ _id: req.params.id, ...visibilityScope(req) })
  if (!customer) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng')
  }

  const previous = customer.toObject()
  const previousSupportIds = (customer[SUPPORT_FIELD] || []).map(String)
  const payload = pickCustomerPayload(req.body)

  // Chỉ admin được đổi nhân viên phụ trách. Frontend gửi lại nguyên danh sách cũ thì bỏ qua, không coi là đổi.
  let support = null
  if (Object.hasOwn(payload, SUPPORT_FIELD)) {
    const incoming = payload[SUPPORT_FIELD]
    if (sameIdSet(incoming, previousSupportIds)) {
      delete payload[SUPPORT_FIELD]
    } else if (!canViewAllCustomers(req)) {
      return fail(
        res,
        StatusCodes.FORBIDDEN,
        'Chỉ admin được thay đổi nhân viên phụ trách khách hàng.'
      )
    } else {
      support = await validateSupportStaff(incoming)
      if (support.error) return fail(res, StatusCodes.BAD_REQUEST, support.error)
      payload[SUPPORT_FIELD] = support.ids
    }
  }

  customer.set(payload)
  const duplicateMessage = await findDuplicateCustomerMessage(customer)
  if (duplicateMessage) {
    return fail(res, StatusCodes.CONFLICT, duplicateMessage)
  }

  const invoiceFieldsChanged = hasInvoiceCustomerFieldsChanged(previous, customer)
  let syncedUnpaidInvoices = 0
  if (invoiceFieldsChanged) {
    await mongoose.connection.transaction(async (session) => {
      await customer.save({ session }) // chạy đầy đủ validator có điều kiện + pre('validate')
      // Chỉ đồng bộ sang hóa đơn UNPAID; hóa đơn PAID giữ nguyên snapshot tại thời điểm thu tiền
      const unpaidInvoices = await Invoice.find({
        customerId: customer._id,
        paymentStatus: 'UNPAID',
      }).session(session)
      for (const invoice of unpaidInvoices) {
        applyCustomerSnapshotToInvoice(invoice, customer)
        await invoice.save({ session })
      }
      syncedUnpaidInvoices = unpaidInvoices.length
    })
  } else {
    await customer.save() // chạy đầy đủ validator có điều kiện + pre('validate')
  }

  // Đổi loại khách hàng thì so sánh toàn bộ field, vì field của loại cũ bị xóa
  const changedFields = Object.hasOwn(payload, 'customerType')
    ? CUSTOMER_AUDIT_FIELDS
    : CUSTOMER_AUDIT_FIELDS.filter((field) => Object.hasOwn(payload, field))

  await recordAuditLog({
    req,
    action: 'CUSTOMER_UPDATE',
    targetType: 'Customer',
    targetId: customer._id,
    summary: 'Cập nhật khách hàng',
    details: {
      targetName: customer.fullName,
      syncedUnpaidInvoices,
      changes: getAuditChanges(previous, customer, changedFields),
      ...(support && {
        supportStaff: {
          before: previousSupportIds,
          after: support.users.map((u) => ({ _id: u._id, displayName: u.displayName, role: u.role })),
        },
      }),
    },
  })
  await customer.populate(SUPPORT_FIELD, SUPPORT_POPULATE)
  return ok(res, customer)
})

const deleteCustomer = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng')
  }
  // Cùng phạm vi với xem / sửa: ngoài phạm vi phụ trách thì coi như không tồn tại
  const customer = await Customer.findOne({ _id: req.params.id, ...visibilityScope(req) })
  if (!customer) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng')
  }

  // Chỉ cho xóa khi khách hàng không còn dự án nào (kể cả dự án đã lưu trữ) và không còn hóa đơn UNPAID
  const [projectCount, unpaidInvoiceCount, unpaidAdjustmentCount] = await Promise.all([
    Project.countDocuments({ customerId: customer._id }),
    Invoice.countDocuments({ customerId: customer._id, paymentStatus: 'UNPAID' }),
    InvoiceAdjustment.countDocuments({ customerId: customer._id, ...UNPAID_ADJUSTMENT }),
  ])
  const blockReason = getDeleteCustomerBlockReason({
    projectCount,
    unpaidInvoiceCount,
    unpaidAdjustmentCount,
  })
  if (blockReason) {
    return fail(res, StatusCodes.CONFLICT, blockReason)
  }

  await customer.deleteOne()
  await recordAuditLog({
    req,
    action: 'CUSTOMER_DELETE',
    targetType: 'Customer',
    targetId: customer._id,
    targetName: customer.fullName,
    summary: `Xóa khách hàng "${customer.fullName}"`,
    details: { changes: getAuditChanges(customer, null, CUSTOMER_AUDIT_FIELDS) },
  })
  return okMessage(res, 'Đã xóa khách hàng')
})

const bulkDeleteCustomers = asyncHandler(async (req, res) => {
  const parsed = parseBulkIds(req.body?.ids)
  if (parsed.error) return fail(res, StatusCodes.BAD_REQUEST, parsed.error)

  const { validIds, invalidFailures } = partitionObjectIds(
    parsed.ids,
    'Không tìm thấy khách hàng'
  )
  const objectIds = validIds.map((id) => new mongoose.Types.ObjectId(id))

  const [customers, projectCounts, unpaidCounts, adjustmentCounts] =
    objectIds.length > 0
      ? await Promise.all([
          Customer.find({ _id: { $in: objectIds }, ...visibilityScope(req) }),
          Project.aggregate([
            { $match: { customerId: { $in: objectIds } } },
            { $group: { _id: '$customerId', count: { $sum: 1 } } },
          ]),
          Invoice.aggregate([
            { $match: { customerId: { $in: objectIds }, paymentStatus: 'UNPAID' } },
            { $group: { _id: '$customerId', count: { $sum: 1 } } },
          ]),
          InvoiceAdjustment.aggregate([
            { $match: { customerId: { $in: objectIds }, ...UNPAID_ADJUSTMENT } },
            { $group: { _id: '$customerId', count: { $sum: 1 } } },
          ]),
        ])
      : [[], [], [], []]

  const customerMap = new Map(customers.map((c) => [String(c._id), c]))
  const projectCountMap = new Map(projectCounts.map((r) => [String(r._id), r.count]))
  const unpaidCountMap = new Map(unpaidCounts.map((r) => [String(r._id), r.count]))

  const adjustmentCountMap = new Map(adjustmentCounts.map((r) => [String(r._id), r.count]))

  const deletable = []
  const failed = [...invalidFailures]

  for (const id of validIds) {
    const customer = customerMap.get(id)
    if (!customer) {
      failed.push({ id, name: id, reason: 'Không tìm thấy khách hàng' })
      continue
    }
    const blockReason = getDeleteCustomerBlockReason({
      projectCount: projectCountMap.get(id) || 0,
      unpaidInvoiceCount: unpaidCountMap.get(id) || 0,
      unpaidAdjustmentCount: adjustmentCountMap.get(id) || 0,
    })
    if (blockReason) {
      failed.push({ id, name: customer.fullName, reason: `${customer.fullName}: ${blockReason}` })
      continue
    }
    deletable.push(customer)
  }

  const deletedIds = deletable.map((c) => String(c._id))
  if (deletable.length > 0) {
    await Customer.deleteMany({ _id: { $in: deletable.map((c) => c._id) } })
    for (const customer of deletable) {
      await recordAuditLog({
        req,
        action: 'CUSTOMER_DELETE',
        targetType: 'Customer',
        targetId: customer._id,
        targetName: customer.fullName,
        summary: `Xóa khách hàng "${customer.fullName}"`,
        details: { changes: getAuditChanges(customer, null, CUSTOMER_AUDIT_FIELDS) },
      })
    }
  }

  return respondBulkDelete(res, {
    deletedIds,
    failed,
    entityLabel: 'khách hàng',
  })
})

export {
  createCustomer,
  getCustomers,
  getSupportStaffOptions,
  getCustomerById,
  updateCustomer,
  deleteCustomer,
  bulkDeleteCustomers,
}