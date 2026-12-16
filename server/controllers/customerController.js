import { StatusCodes } from 'http-status-codes'
import Customer from '#models/Customer.js'
import Project from '#models/Project.js'
import { getAuditChanges, recordAuditLog } from '#utils/auditLogger.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { fail, ok, okMessage } from '#utils/response.js'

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

const pickCustomerPayload = (body) =>
  Object.fromEntries(
    Object.entries(body || {}).filter(([key]) => CUSTOMER_AUDIT_FIELDS.includes(key))
  )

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
  const customer = new Customer(pickCustomerPayload(req.body))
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
    details: { changes: getAuditChanges(null, customer, CUSTOMER_AUDIT_FIELDS) },
  })
  return ok(res, customer, StatusCodes.CREATED)
})

const getCustomers = asyncHandler(async (req, res) => {
  const customers = await Customer.find().sort({ createdAt: -1 })
  return ok(res, customers)
})

const getCustomerById = asyncHandler(async (req, res) => {
  const customer = await Customer.findById(req.params.id)
  if (!customer) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng')
  }
  return ok(res, customer)
})

const updateCustomer = asyncHandler(async (req, res) => {
  const customer = await Customer.findById(req.params.id)
  if (!customer) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng')
  }

  const previous = customer.toObject()
  const payload = pickCustomerPayload(req.body)

  customer.set(payload)
  const duplicateMessage = await findDuplicateCustomerMessage(customer)
  if (duplicateMessage) {
    return fail(res, StatusCodes.CONFLICT, duplicateMessage)
  }

  await customer.save() // chạy đầy đủ validator có điều kiện + pre('validate')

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
      changes: getAuditChanges(previous, customer, changedFields),
    },
  })
  return ok(res, customer)
})

const deleteCustomer = asyncHandler(async (req, res) => {
  const customer = await Customer.findById(req.params.id)
  if (!customer) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng')
  }

  // Chỉ cho xóa khi khách hàng không còn dự án nào (kể cả dự án đã lưu trữ)
  const projectCount = await Project.countDocuments({ customerId: customer._id })
  if (projectCount > 0) {
    return fail(
      res,
      StatusCodes.CONFLICT,
      `Không thể xóa: khách hàng đang có ${projectCount} dự án. Hãy xóa hoặc chuyển các dự án này trước.`
    )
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

export { createCustomer, getCustomers, getCustomerById, updateCustomer, deleteCustomer }