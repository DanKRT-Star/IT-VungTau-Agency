import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Customer from '#models/Customer.js'
import Invoice from '#models/Invoice.js'
import { UNCOLLECTED_STATUSES } from '#services/invoiceVoidService.js'

export const CUSTOMER_PROFILE_FIELDS = [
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

const INVOICE_CUSTOMER_FIELDS = ['fullName', 'phone', 'email', 'address']

export const pickCustomerProfilePayload = (body) =>
  Object.fromEntries(
    Object.entries(body || {}).filter(([key]) => CUSTOMER_PROFILE_FIELDS.includes(key))
  )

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

// CCCD (cá nhân) và mã số thuế (doanh nghiệp) xác định một khách hàng nên không được trùng
export const findDuplicateCustomerMessage = async (customer, session = null) => {
  const rule =
    customer.customerType === 'business'
      ? { field: 'taxCode', label: 'Mã số thuế' }
      : { field: 'cccd', label: 'Số CCCD' }
  const rawValue = customer[rule.field]
  const value =
    rawValue === undefined || rawValue === null ? '' : String(rawValue).trim()
  if (!value) return null

  const query = Customer.findOne({
    [rule.field]: value,
    _id: { $ne: customer._id },
  }).select('fullName')
  if (session) query.session(session)
  const existing = await query.lean()

  return existing ? `${rule.label} đã được dùng cho khách hàng "${existing.fullName}".` : null
}

// Cập nhật thông tin khách hàng và đồng bộ snapshot sang các hóa đơn chưa thu (DRAFT, UNPAID).
// Dùng chung giữa PUT /customers/:id và duyệt ticket PROFILE_CHANGE.
export const applyCustomerProfileUpdate = async ({
  customer,
  payload,
  session: externalSession = null,
}) => {
  const previous = customer.toObject()
  customer.set(payload)

  const duplicateMessage = await findDuplicateCustomerMessage(customer, externalSession)
  if (duplicateMessage) {
    const err = new Error(duplicateMessage)
    err.statusCode = StatusCodes.CONFLICT
    throw err
  }

  const invoiceFieldsChanged = hasInvoiceCustomerFieldsChanged(previous, customer)
  let syncedUnpaidInvoices = 0

  const persist = async (session) => {
    await customer.save(session ? { session } : undefined)
    if (!invoiceFieldsChanged) return
    // Đồng bộ cả hóa đơn VOID có thể khôi phục (statusBeforeVoid nằm trong UNCOLLECTED_STATUSES)
    // để nếu mở lại dự án đã hủy thì hóa đơn mang đúng thông tin mới của khách hàng.
    const unpaidInvoices = await Invoice.find({
      customerId: customer._id,
      $or: [
        { paymentStatus: { $in: UNCOLLECTED_STATUSES } },
        { paymentStatus: 'VOID', statusBeforeVoid: { $in: UNCOLLECTED_STATUSES } },
      ],
    }).session(session)
    for (const invoice of unpaidInvoices) {
      applyCustomerSnapshotToInvoice(invoice, customer)
      await invoice.save({ session })
    }
    syncedUnpaidInvoices = unpaidInvoices.length
  }

  if (externalSession) {
    await persist(externalSession)
  } else if (invoiceFieldsChanged) {
    await mongoose.connection.transaction(async (txSession) => {
      await persist(txSession)
    })
  } else {
    await persist(null)
  }

  return {
    previous,
    customer,
    syncedUnpaidInvoices,
    invoiceFieldsChanged,
  }
}
