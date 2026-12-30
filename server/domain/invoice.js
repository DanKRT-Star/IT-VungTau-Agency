import { allocateInvoiceDiscount, serviceCycleAmounts } from '#domain/financials.js'
import { unitLabel } from '#utils/format.js'
import { formatVnDateKey } from '#utils/time.js'

const amount = (value) => Math.round(Number(value || 0))

export const makeInvoiceNumber = (id, issuedAt) =>
  `HD-${formatVnDateKey(issuedAt)}-${String(id).toUpperCase()}`

const buildInvoiceData = ({
  project,
  customer,
  sourceType,
  issuedAt,
  lines,
  discount = 0,
}) => {
  const allocation = allocateInvoiceDiscount(lines, discount)
  const items = allocation.lines.map((line) => {
    const netSubtotal = line.revenue - line.discountExVat
    const vatAmount = amount((netSubtotal * line.vatRate) / 100)
    return {
      lineId: line.lineId ?? null,
      description: line.description,
      quantity: line.quantity,
      unit: line.unit,
      unitPrice: amount(line.unitPrice),
      vatRate: line.vatRate,
      subtotal: amount(line.revenue),
      discountAmount: amount(line.discountGross),
      vatAmount,
      total: Math.max(0, amount(netSubtotal + vatAmount)),
      periodStart: line.periodStart || null,
      periodEnd: line.periodEnd || null,
    }
  })

  return {
    projectId: project._id,
    leadId: project.leadId ?? null, // snapshot PM lúc xuất hóa đơn
    customerId: project.customerId,
    sourceType,
    issuedAt,
    customerName: customer.fullName,
    customerPhone: customer.phone,
    customerEmail: customer.email,
    customerAddress: customer.address,
    projectName: project.projectName,
    items,
    subtotal: items.reduce((sum, item) => sum + item.subtotal, 0),
    discountAmount: items.reduce((sum, item) => sum + item.discountAmount, 0),
    vatAmount: items.reduce((sum, item) => sum + item.vatAmount, 0),
    total: items.reduce((sum, item) => sum + item.total, 0),
    paymentStatus: 'UNPAID',
  }
}

const serviceItemLine = (item) => ({
  lineId: `${item._id}:sale`,
  description: item.packageName,
  quantity: Number(item.duration),
  unit: unitLabel(item.durationUnit),
  unitPrice: Number(item.sellingPrice),
  ...serviceCycleAmounts(item),
  vatRate: Number(item.vatRate || 0),
  periodStart: item.startDate,
  periodEnd: item.endDate,
})

// Hóa đơn cho các gói được thêm vào dự án sau khi đã tạo (không gồm phí làm web, không giảm giá)
export const buildAddedItemsInvoiceData = (project, customer, items, issuedAt = new Date()) =>
  buildInvoiceData({
    project,
    customer,
    sourceType: 'SALE',
    issuedAt,
    lines: items.map(serviceItemLine),
    discount: 0,
  })

export const buildSaleInvoiceData = (project, customer, issuedAt = new Date()) => {
  const lines = []
  if (Number(project.websiteDevFee || 0) > 0) {
    lines.push({
      lineId: 'web',
      description: 'Phí làm web',
      quantity: 1,
      unit: 'dịch vụ',
      unitPrice: Number(project.websiteDevFee),
      revenue: Number(project.websiteDevFee),
      cost: Number(project.websiteDevCost || 0),
      vatRate: 0,
    })
  }

  for (const item of project.serviceItems || []) {
    lines.push(serviceItemLine(item))
  }

  return buildInvoiceData({
    project,
    customer,
    sourceType: 'SALE',
    issuedAt,
    lines,
    discount: Number(project.discount || 0),
  })
}

export const buildRenewalInvoiceData = (
  project,
  customer,
  item,
  renewal,
  issuedAt = new Date()
) => buildBatchRenewalInvoiceData(project, customer, [{ item, renewal }], issuedAt)

export const buildBatchRenewalInvoiceData = (
  project,
  customer,
  renewals,
  issuedAt = new Date()
) =>
  buildInvoiceData({
    project,
    customer,
    sourceType: 'RENEWAL',
    issuedAt,
    lines: renewals.map(({ item, renewal }) => ({
      lineId: `${item._id}:renewal:${renewal._id}`,
      description: item.packageName,
      quantity: Number(renewal.duration),
      unit: unitLabel(renewal.durationUnit),
      unitPrice: Number(renewal.sellingPrice),
      ...serviceCycleAmounts(renewal),
      vatRate: Number(renewal.vatRate || 0),
      periodStart:
        renewal.previousEndDate && renewal.previousEndDate > issuedAt
          ? renewal.previousEndDate
          : issuedAt,
      periodEnd: renewal.newEndDate,
    })),
  })
export const makeAdjustmentNumber = (id, issuedAt) =>
  `DC-${formatVnDateKey(issuedAt)}-${String(id).toUpperCase()}`

const TOTAL_FIELDS = ['subtotal', 'discountAmount', 'vatAmount', 'total']

export const pickInvoiceTotals = (source) =>
  Object.fromEntries(TOTAL_FIELDS.map((field) => [field, amount(source?.[field])]))

const ITEM_COMPARE_FIELDS = ['description', 'quantity', 'unitPrice', 'vatRate', 'subtotal', 'discountAmount', 'vatAmount', 'total']

const itemSignature = (items = []) =>
  JSON.stringify(
    items.map((item) => ITEM_COMPARE_FIELDS.map((field) => (field === 'description' ? String(item?.[field] ?? '') : Number(item?.[field] ?? 0))))
  )

// So hóa đơn hiện tại với bản dựng lại từ dự án đã sửa (rebuilt = kết quả buildSaleInvoiceData / buildAddedItemsInvoiceData).
// Trả null nếu không có gì thay đổi; ngược lại trả dữ liệu phiếu điều chỉnh (chưa có số phiếu / người lập).
export const buildInvoiceAdjustment = (invoice, rebuilt) => {
  if (!rebuilt) return null
  const before = pickInvoiceTotals(invoice)
  const after = pickInvoiceTotals(rebuilt)
  const delta = Object.fromEntries(TOTAL_FIELDS.map((field) => [field, after[field] - before[field]]))
  const totalsChanged = TOTAL_FIELDS.some((field) => delta[field] !== 0)
  const itemsChanged = itemSignature(invoice.items) !== itemSignature(rebuilt.items)
  if (!totalsChanged && !itemsChanged) return null
  return {
    before,
    after,
    delta,
    afterItems: (rebuilt.items || []).map((item) => ({
      lineId: item.lineId ?? null,
      periodStart: item.periodStart ?? null,
      periodEnd: item.periodEnd ?? null,
      description: item.description,
      quantity: item.quantity,
      unit: item.unit,
      unitPrice: item.unitPrice,
      vatRate: item.vatRate,
      subtotal: item.subtotal,
      discountAmount: item.discountAmount,
      vatAmount: item.vatAmount,
      total: item.total,
    })),
  }
}

// Dòng của hóa đơn gia hạn ứng với một lần gia hạn (hóa đơn không lưu id gói nên đối chiếu theo nội dung)
export const isRenewalInvoiceLine = (line, item, renewal) =>
  line.lineId ? line.lineId === `${item._id}:renewal:${renewal._id}` :
  String(line.description) === String(item.packageName) &&
  Number(line.quantity) === Number(renewal.duration) &&
  Number(line.unitPrice) === Math.round(Number(renewal.sellingPrice)) &&
  Number(line.vatRate || 0) === Number(renewal.vatRate || 0) &&
  (!line.periodEnd ||
    !renewal.newEndDate ||
    new Date(line.periodEnd).getTime() === new Date(renewal.newEndDate).getTime())

export const sumInvoiceLines = (lines) => ({
  subtotal: lines.reduce((sum, line) => sum + Number(line.subtotal || 0), 0),
  discountAmount: lines.reduce((sum, line) => sum + Number(line.discountAmount || 0), 0),
  vatAmount: lines.reduce((sum, line) => sum + Number(line.vatAmount || 0), 0),
  total: lines.reduce((sum, line) => sum + Number(line.total || 0), 0),
})

