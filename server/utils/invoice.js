import { allocateInvoiceDiscount } from './financials.js'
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
  description: item.packageName,
  quantity: Number(item.duration),
  unit: item.durationUnit === 'YEAR' ? 'năm' : 'tháng',
  unitPrice: Number(item.sellingPrice),
  revenue: Number(item.sellingPrice) * Number(item.duration),
  cost: Number(item.costPrice) * Number(item.duration),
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
        description: item.packageName,
        quantity: Number(renewal.duration),
        unit: renewal.durationUnit === 'YEAR' ? 'năm' : 'tháng',
        unitPrice: Number(renewal.sellingPrice),
        revenue: Number(renewal.sellingPrice) * Number(renewal.duration),
        cost: Number(renewal.costPrice) * Number(renewal.duration),
        vatRate: Number(renewal.vatRate || 0),
        periodStart:
          renewal.previousEndDate && renewal.previousEndDate > issuedAt
            ? renewal.previousEndDate
            : issuedAt,
        periodEnd: renewal.newEndDate,
      })),
  })
