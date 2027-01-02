import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Customer from '#models/Customer.js'
import Invoice from '#models/Invoice.js'
import { UNCOLLECTED_STATUSES } from '#services/invoiceVoidService.js'
import { countOpenBalancesByCustomer } from '#services/invoiceBalanceService.js'
import Project from '#models/Project.js'
import User from '#models/User.js'
import OtpChallenge from '#models/OtpChallenge.js'
import Ticket, { TERMINAL_TICKET_STATUSES } from '#modules/ticket/Ticket.js'
import { hasPermission } from '#domain/permissions.js'
import { principalTypeFilter, revokeSessions } from '#utils/sessions.js'
import { revokeRemovedSupportStaffFromChat } from '#modules/chat/chatService.js'
import { getCustomerScope } from '#domain/customerAccess.js'
import { getAuditChanges, recordAuditLog } from '#utils/auditLogger.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import logger from '#utils/logger.js'
import { parseBulkIds, partitionObjectIds, respondBulkDelete } from '#utils/bulkDelete.js'
import { fail, ok, okPaged, okMessage } from '#utils/response.js'
import {
  formatCustomerSupportStaff,
  getSupportStaffSlot,
  sameIdSet,
  toIdList,
  toSupportStaffOption,
  validateSupportStaff,
} from '#domain/supportStaff.js'
import {
  buildPaginationMeta,
  buildSearchRegex,
  getAsString,
  parsePagination,
  readSearchQuery,
} from '#utils/pagination.js'

import {
  CUSTOMER_PROFILE_FIELDS,
  applyCustomerProfileUpdate,
  applyCustomerSnapshotToInvoice,
  findDuplicateCustomerMessage,
  hasInvoiceCustomerFieldsChanged,
  pickCustomerProfilePayload,
} from '#services/customerProfileService.js'

const CUSTOMER_AUDIT_FIELDS = CUSTOMER_PROFILE_FIELDS

// Nhân viên phụ trách (1 PM + 1 kinh doanh), không nằm trong CUSTOMER_AUDIT_FIELDS vì là mảng id:
// ghi riêng vào details.supportStaff của audit log
const SUPPORT_FIELD = 'supportStaffIds'
const SUPPORT_POPULATE = 'displayName username role phone email permissions isActive'

const canViewAllCustomers = (req) => hasPermission(req.user, 'customer.view_all')

// Người có customer.view_all (admin) thấy mọi khách hàng; còn lại chỉ thấy khách hàng mình được gán phụ trách
const visibilityScope = (req) => getCustomerScope(req.user)

const pickCustomerPayload = (body) => {
  const payload = pickCustomerProfilePayload(body)
  if (Object.hasOwn(body || {}, SUPPORT_FIELD)) payload[SUPPORT_FIELD] = toIdList(body[SUPPORT_FIELD])
  return payload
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
  return ok(res, formatCustomerSupportStaff(customer), StatusCodes.CREATED)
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
        { username: regex },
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

  return okPaged(
    res,
    customers.map(formatCustomerSupportStaff),
    buildPaginationMeta(paging, total)
  )
})

// Danh sách nhân viên có thể phụ trách khách hàng, phân nhóm theo QUYỀN (project.lead / customer.view) thay vì role.
// Không đi qua /auth/users nên nhân viên có quyền customer.view vẫn chọn được người phụ trách khi tạo khách hàng.
// Chỉ trả thông tin tối thiểu để chọn, không lộ email / tên đăng nhập / danh sách permissions.
const getSupportStaffOptions = asyncHandler(async (req, res) => {
  const users = await User.find({ role: { $ne: 'admin' }, isActive: true })
    .select('_id displayName role phone permissions isActive')
    .sort({ displayName: 1 })
    .lean()
  const pm = []
  const sales = []
  for (const user of users) {
    const slot = getSupportStaffSlot(user)
    if (slot === 'pm') pm.push(toSupportStaffOption(user))
    else if (slot === 'sales') sales.push(toSupportStaffOption(user))
  }
  return ok(res, { pm, sales })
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
  return ok(res, formatCustomerSupportStaff(customer))
})

export { applyCustomerSnapshotToInvoice, hasInvoiceCustomerFieldsChanged }

export const getDeleteCustomerBlockReason = ({
  projectCount = 0,
  unpaidInvoiceCount = 0,
  openBalanceCount = 0,
}) => {
  if (projectCount > 0) {
    return `Không thể xóa: khách hàng đang có ${projectCount} dự án. Hãy xóa hoặc chuyển các dự án này trước.`
  }
  if (unpaidInvoiceCount > 0) {
    return `Không thể xóa: khách hàng đang có ${unpaidInvoiceCount} hóa đơn chưa thanh toán.`
  }
  if (openBalanceCount > 0) {
    return `Không thể xóa: khách hàng có ${openBalanceCount} hóa đơn còn chênh lệch chưa thu hoặc chưa hoàn.`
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

  const previousSupportIds = (customer[SUPPORT_FIELD] || []).map(String)
  const previousEmail = String(customer.email ?? '').trim().toLowerCase()
  const payload = pickCustomerPayload(req.body)

  const hasIncomingEmail = Object.hasOwn(payload, 'email')
  const incomingEmail = hasIncomingEmail
    ? String(payload.email ?? '').trim().toLowerCase()
    : previousEmail
  const isPortalEmailChanging =
    Boolean(customer.username) && hasIncomingEmail && incomingEmail !== previousEmail
  if (isPortalEmailChanging && !hasPermission(req.user, 'customer.account_manage')) {
    return fail(
      res,
      StatusCodes.FORBIDDEN,
      'Chỉ người có quyền quản lý tài khoản cổng khách hàng mới được đổi email đăng nhập nhận OTP.'
    )
  }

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

  const { previous, syncedUnpaidInvoices } = await applyCustomerProfileUpdate({
    customer,
    payload,
  })

  if (isPortalEmailChanging) {
    await revokeSessions({ userId: customer._id, ...principalTypeFilter('customer') })
    await OtpChallenge.deleteMany({ userId: customer._id, ...principalTypeFilter('customer') })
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
  if (support) {
    const nextIdSet = new Set(support.ids.map(String))
    const removedSupportIds = previousSupportIds.filter((id) => !nextIdSet.has(String(id)))
    if (removedSupportIds.length > 0) {
      await revokeRemovedSupportStaffFromChat(customer._id, removedSupportIds).catch((err) => {
        logger.error(
          `[Customer] Không gỡ được nhân viên khỏi phòng chat khách ${customer._id}:`,
          err?.message || err
        )
      })
    }
  }
  await customer.populate(SUPPORT_FIELD, SUPPORT_POPULATE)
  return ok(res, formatCustomerSupportStaff(customer))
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

  // Chỉ cho xóa khi khách hàng không còn dự án nào (kể cả đã lưu trữ), hóa đơn UNPAID hoặc ticket đang mở
  await mongoose.connection.transaction(async (session) => {
    const projectCount = await Project.countDocuments({ customerId: customer._id }).session(session)
    const unpaidInvoiceCount = await Invoice.countDocuments({
      customerId: customer._id,
      paymentStatus: { $in: UNCOLLECTED_STATUSES },
      total: { $gt: 0 },
    }).session(session)
    const openBalances = await countOpenBalancesByCustomer([customer._id], session)
    const openTicketCount = await Ticket.countDocuments({
      customerId: customer._id,
      status: { $nin: TERMINAL_TICKET_STATUSES },
    }).session(session)
    const blockReason =
      getDeleteCustomerBlockReason({
        projectCount,
        unpaidInvoiceCount,
        openBalanceCount: openBalances.get(String(customer._id)) || 0,
      }) ||
      (openTicketCount > 0
        ? `Khách hàng đang có ${openTicketCount} ticket chưa đóng. Hãy hoàn tất hoặc hủy ticket trước khi xóa`
        : null)
    if (blockReason) {
      throw Object.assign(new Error(blockReason), { statusCode: StatusCodes.CONFLICT })
    }
    await customer.deleteOne({ session })
    await recordAuditLog({
      req,
      session,
      action: 'CUSTOMER_DELETE',
      targetType: 'Customer',
      targetId: customer._id,
      targetName: customer.fullName,
      summary: `Xóa khách hàng "${customer.fullName}"`,
      details: { changes: getAuditChanges(customer, null, CUSTOMER_AUDIT_FIELDS) },
    })
  })
  await revokeSessions({ userId: customer._id, ...principalTypeFilter('customer') })
  await OtpChallenge.deleteMany({ userId: customer._id, ...principalTypeFilter('customer') })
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
  const scope = visibilityScope(req)

  let deletedIds = []
  let deletableIds = []
  let failed = [...invalidFailures]

  await mongoose.connection.transaction(async (session) => {
    const txDeletable = []
    const txFailed = [...invalidFailures]

    if (objectIds.length > 0) {
      // Chạy tuần tự trên cùng MongoDB ClientSession (không dùng Promise.all song song)
      const customers = await Customer.find({ _id: { $in: objectIds }, ...scope }).session(session)
      const projectCounts = await Project.aggregate([
        { $match: { customerId: { $in: objectIds } } },
        { $group: { _id: '$customerId', count: { $sum: 1 } } },
      ]).session(session)
      const unpaidCounts = await Invoice.aggregate([
        {
          $match: {
            customerId: { $in: objectIds },
            paymentStatus: { $in: UNCOLLECTED_STATUSES },
            total: { $gt: 0 },
          },
        },
        { $group: { _id: '$customerId', count: { $sum: 1 } } },
      ]).session(session)
      const openBalances = await countOpenBalancesByCustomer(objectIds, session)
      const openTicketCounts = await Ticket.aggregate([
        { $match: { customerId: { $in: objectIds }, status: { $nin: TERMINAL_TICKET_STATUSES } } },
        { $group: { _id: '$customerId', count: { $sum: 1 } } },
      ]).session(session)

      const customerMap = new Map(customers.map((c) => [String(c._id), c]))
      const projectCountMap = new Map(projectCounts.map((r) => [String(r._id), r.count]))
      const unpaidCountMap = new Map(unpaidCounts.map((r) => [String(r._id), r.count]))
      const openTicketCountMap = new Map(openTicketCounts.map((r) => [String(r._id), r.count]))

      for (const id of validIds) {
        const customer = customerMap.get(id)
        if (!customer) {
          txFailed.push({ id, name: id, reason: 'Không tìm thấy khách hàng' })
          continue
        }
        const openTickets = openTicketCountMap.get(id) || 0
        const blockReason =
          getDeleteCustomerBlockReason({
            projectCount: projectCountMap.get(id) || 0,
            unpaidInvoiceCount: unpaidCountMap.get(id) || 0,
            openBalanceCount: openBalances.get(id) || 0,
          }) ||
          (openTickets > 0
            ? `Khách hàng đang có ${openTickets} ticket chưa đóng. Hãy hoàn tất hoặc hủy ticket trước khi xóa`
            : null)
        if (blockReason) {
          txFailed.push({
            id,
            name: customer.fullName,
            reason: `${customer.fullName}: ${blockReason}`,
          })
          continue
        }
        txDeletable.push(customer)
      }

      if (txDeletable.length > 0) {
        const txIds = txDeletable.map((c) => c._id)
        await Customer.deleteMany({ _id: { $in: txIds } }, { session })
        for (const customer of txDeletable) {
          await recordAuditLog({
            req,
            session,
            action: 'CUSTOMER_DELETE',
            targetType: 'Customer',
            targetId: customer._id,
            targetName: customer.fullName,
            summary: `Xóa khách hàng "${customer.fullName}"`,
            details: { changes: getAuditChanges(customer, null, CUSTOMER_AUDIT_FIELDS) },
          })
        }
        deletableIds = txIds
        deletedIds = txDeletable.map((c) => String(c._id))
      } else {
        deletableIds = []
        deletedIds = []
      }
    }

    failed = txFailed
  })

  if (deletableIds.length > 0) {
    await revokeSessions({ userId: { $in: deletableIds }, ...principalTypeFilter('customer') })
    await OtpChallenge.deleteMany({ userId: { $in: deletableIds }, ...principalTypeFilter('customer') })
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