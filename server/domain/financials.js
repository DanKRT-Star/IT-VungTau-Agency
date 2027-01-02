import { num } from '#utils/numbers.js'
import { refId } from '#utils/ids.js'

// ---- Công thức tiền: mọi nơi tính doanh thu / giá vốn / VAT của gói dịch vụ đều gọi vào đây ----

// Tiền của một kỳ dịch vụ (gói gốc hoặc một lần gia hạn): đơn giá × thời lượng
export const serviceCycleAmounts = (entry) => {
  const duration = num(entry.duration) || 1
  return {
    revenue: num(entry.sellingPrice) * duration,
    cost: num(entry.costPrice) * duration,
  }
}

// Cộng VAT vào số tiền chưa thuế
export const addVat = (amount, vatRate) => amount * (1 + num(vatRate) / 100)

export const calculateInvoiceGrossTotal = (lines) =>
  lines.reduce((sum, line) => sum + addVat(num(line.revenue), line.vatRate), 0)

export const allocateInvoiceDiscount = (lines, discount) => {
  const grossTotal = calculateInvoiceGrossTotal(lines)
  const appliedDiscount = Math.min(Math.max(num(discount), 0), grossTotal)
  let allocated = 0
  let lastPositiveLine = -1

  lines.forEach((line, index) => {
    if (num(line.revenue) > 0) lastPositiveLine = index
  })

  const allocatedLines = lines.map((line, index) => {
    const revenue = num(line.revenue)
    const vatRate = num(line.vatRate)
    const lineGross = addVat(revenue, vatRate)
    const discountGross =
      lineGross <= 0
        ? 0
        : index === lastPositiveLine
          ? appliedDiscount - allocated
          : (appliedDiscount * lineGross) / grossTotal
    allocated += discountGross
    const discountExVat = discountGross / (1 + vatRate / 100)

    return {
      ...line,
      revenue,
      cost: num(line.cost),
      vatRate,
      discountGross,
      discountExVat,
      discountVat: discountGross - discountExVat,
    }
  })

  return {
    grossTotal,
    discountGross: appliedDiscount,
    discountExVat: allocatedLines.reduce((sum, line) => sum + line.discountExVat, 0),
    discountVat: allocatedLines.reduce((sum, line) => sum + line.discountVat, 0),
    lines: allocatedLines,
  }
}

// Trường định danh gói dịch vụ dùng chung cho sự kiện tài chính
const serviceRefs = (item) => ({
  serviceItemId: refId(item._id),
  serviceId: refId(item.serviceId),
  vendorId: refId(item.vendorId),
  packageName: item.packageName,
})

// Một dòng bán dịch vụ. `pricing` là nơi lấy đơn giá / thời lượng / VAT: chính gói (bán lần đầu)
// hoặc một lần gia hạn (giá tại thời điểm gia hạn).
const buildServiceLine = (item, lineId, pricing = item) => ({
  lineId,
  ...serviceRefs(item),
  kind: 'SERVICE',
  packageId: refId(item.packageId),
  ...serviceCycleAmounts(pricing),
  vatRate: num(pricing.vatRate),
})

const noDiscount = { discountGross: 0, discountExVat: 0, discountVat: 0 }

const serviceItemLineId = (item) => String(item._id || `item-${item.packageName}`)

const initialSaleLines = (project) => [
  {
    lineId: 'web',
    kind: 'WEB',
    packageName: 'Phí làm web',
    revenue: num(project.websiteDevFee),
    cost: num(project.websiteDevCost),
    vatRate: 0,
  },
  ...(project.serviceItems || []).map((item) => buildServiceLine(item, serviceItemLineId(item))),
]

export const calculateProjectInvoiceGrossTotal = (project) =>
  calculateInvoiceGrossTotal(initialSaleLines(project))

const financialEventLine = (line) => ({
  ...line,
  grossRevenue: line.revenue,
  revenue: line.revenue - line.discountExVat,
})

export const createInitialSaleEvent = (project, occurredAt = project.createdAt || new Date()) => {
  const allocation = allocateInvoiceDiscount(initialSaleLines(project), project.discount)
  return {
    eventType: 'SALE',
    isInitial: true,
    occurredAt,
    customerId: refId(project.customerId),
    lines: allocation.lines.map(financialEventLine),
  }
}

export const createServiceSaleEvent = (item, customerId, occurredAt = new Date()) => {
  const line = { ...buildServiceLine(item, serviceItemLineId(item)), ...noDiscount }
  return {
    eventType: 'SALE',
    isInitial: false,
    occurredAt,
    customerId: refId(customerId),
    serviceItemId: refId(item._id),
    lines: [financialEventLine(line)],
  }
}

export const createFinancialAdjustmentEvent = (before, after, occurredAt = new Date()) => {
  const adjustments = new Map()
  const addAdjustment = (line, values) => {
    const current = adjustments.get(line.lineId) || {
      ...line,
      grossRevenue: 0,
      revenue: 0,
      cost: 0,
      discountGross: 0,
      discountExVat: 0,
      discountVat: 0,
    }
    for (const [key, value] of Object.entries(values)) current[key] += value
    adjustments.set(line.lineId, current)
  }

  const beforeLines = initialSaleLines(before)
  const afterLines = initialSaleLines(after)
  const afterById = new Map(afterLines.map((line) => [line.lineId, line]))

  for (const previous of beforeLines) {
    const updated = afterById.get(previous.lineId)
    if (!updated) continue
    const grossRevenue = updated.revenue - previous.revenue
    const cost = updated.cost - previous.cost
    if (grossRevenue !== 0 || cost !== 0) {
      addAdjustment(previous, { grossRevenue, revenue: grossRevenue, cost })
    }
  }

  const discountChange = num(after.discount) - num(before.discount)
  if (discountChange !== 0) {
    const targetLines = discountChange > 0 ? afterLines : beforeLines
    const allocation = allocateInvoiceDiscount(targetLines, Math.abs(discountChange))
    const sign = Math.sign(discountChange)
    for (const line of allocation.lines) {
      if (line.discountGross === 0) continue
      addAdjustment(line, {
        revenue: -sign * line.discountExVat,
        discountGross: sign * line.discountGross,
        discountExVat: sign * line.discountExVat,
        discountVat: sign * line.discountVat,
      })
    }
  }

  const lines = [...adjustments.values()].filter(
    (line) =>
      line.grossRevenue !== 0 || line.revenue !== 0 || line.cost !== 0 || line.discountGross !== 0
  )
  if (lines.length === 0) return null

  return {
    eventType: 'ADJUSTMENT',
    isInitial: false,
    occurredAt,
    customerId: refId(before.customerId),
    lines,
  }
}

export const createRenewalEvent = (item, renewal, customerId) => {
  const lineId = `${String(item._id)}:renewal:${String(renewal._id || renewal.renewedAt)}`
  const line = { ...buildServiceLine(item, lineId, renewal), ...noDiscount }
  return {
    eventType: 'RENEWAL',
    isInitial: false,
    occurredAt: renewal.renewedAt,
    customerId: refId(customerId),
    ...serviceRefs(item),
    previousEndDate: renewal.previousEndDate,
    lines: [financialEventLine(line)],
  }
}

export const createChurnEvent = (item, customerId, occurredAt = item.endDate) => ({
  eventType: 'CHURN',
  isInitial: false,
  occurredAt,
  customerId: refId(customerId),
  ...serviceRefs(item),
  previousEndDate: item.endDate,
  lines: [],
})

export const createLegacyFinancialEvents = (project) => {
  const events = [createInitialSaleEvent(project)]

  for (const item of project.serviceItems || []) {
    for (const renewal of item.renewals || []) {
      events.push(createRenewalEvent(item, renewal, project.customerId))
    }
    if (['EXPIRED', 'CANCELLED'].includes(item.status)) {
      events.push(createChurnEvent(item, project.customerId))
    }
  }

  return events
}

export const ensureFinancialEvents = (project) => {
  if (project.financialEvents?.length) return false
  project.financialEvents = createLegacyFinancialEvents(project)
  return true
}

export const computeFinancials = (
  websiteDevFee = 0,
  discount = 0,
  serviceItems = [],
  websiteDevCost = 0
) => {
  const initialServices = serviceItems.filter((item) => item.isInitial !== false)
  const addedServices = serviceItems.filter((item) => item.isInitial === false)

  const initialLines = [
    {
      kind: 'WEB',
      revenue: num(websiteDevFee),
      cost: num(websiteDevCost),
      vatRate: 0,
    },
    ...initialServices.map((item) => ({
      kind: 'SERVICE',
      ...serviceCycleAmounts(item),
      vatRate: num(item.vatRate),
    })),
  ]
  const allocation = allocateInvoiceDiscount(initialLines, discount)
  const saleServices = [
    ...allocation.lines.filter((line) => line.kind === 'SERVICE'),
    ...addedServices.map((item) => ({
      kind: 'SERVICE',
      ...serviceCycleAmounts(item),
      vatRate: num(item.vatRate),
      discountExVat: 0,
    })),
  ]
  const serviceRevenue = saleServices.reduce(
    (sum, line) => sum + line.revenue - line.discountExVat,
    0
  )
  const webDiscountExVat = allocation.lines.find((line) => line.kind === 'WEB')?.discountExVat || 0
  const serviceCost = saleServices.reduce((sum, line) => sum + line.cost, 0)
  const initialVat = saleServices.reduce(
    (sum, line) => sum + (line.revenue - line.discountExVat) * (line.vatRate / 100),
    0
  )
  let renewalRevenue = 0
  let renewalCost = 0
  let renewalVat = 0

  for (const item of serviceItems) {
    for (const renewal of item.renewals || []) {
      const { revenue, cost } = serviceCycleAmounts(renewal)
      renewalRevenue += revenue
      renewalCost += cost
      renewalVat += (revenue * num(renewal.vatRate)) / 100
    }
  }

  const webRevenue = num(websiteDevFee)
  const webCost = num(websiteDevCost)
  const totalServiceRevenue = serviceRevenue + renewalRevenue
  const totalServiceCost = serviceCost + renewalCost
  const vatAmount = initialVat + renewalVat
  const netRevenue = webRevenue + totalServiceRevenue - webDiscountExVat

  return {
    serviceSellingTotal: Math.round(serviceRevenue + renewalRevenue + initialVat + renewalVat),
    serviceSellingExVat: Math.round(serviceRevenue + renewalRevenue),
    serviceCostTotal: Math.round(totalServiceCost),
    vatAmount: Math.round(vatAmount),
    discountExVat: Math.round(allocation.discountExVat),
    discountVat: Math.round(allocation.discountVat),
    grandTotal: Math.max(0, Math.round(netRevenue + vatAmount)),
    estimatedProfit: Math.round(netRevenue - webCost - totalServiceCost),
  }
}

// Tính tổng tài chính của một dự án trực tiếp từ các FinancialEvent đang có hiệu lực (chưa bị supersedes)
export const computeFinancialsFromEvents = (events = []) => {
  let webRevenue = 0
  let webCost = 0
  let serviceSellingExVat = 0
  let serviceCostTotal = 0
  let serviceVat = 0
  let vatAmount = 0
  let discountExVat = 0
  let discountVat = 0

  for (const event of events) {
    for (const line of event.lines || []) {
      const revenue = num(line.revenue)
      const cost = num(line.cost)
      const vat = (revenue * num(line.vatRate)) / 100
      discountExVat += num(line.discountExVat)
      discountVat += num(line.discountVat)
      vatAmount += vat

      if (line.kind === 'WEB') {
        webRevenue += revenue
        webCost += cost
      } else {
        serviceSellingExVat += revenue
        serviceCostTotal += cost
        serviceVat += vat
      }
    }
  }

  const netRevenue = webRevenue + serviceSellingExVat

  return {
    serviceSellingTotal: Math.round(serviceSellingExVat + serviceVat),
    serviceSellingExVat: Math.round(serviceSellingExVat),
    serviceCostTotal: Math.round(serviceCostTotal),
    vatAmount: Math.round(vatAmount),
    discountExVat: Math.round(discountExVat),
    discountVat: Math.round(discountVat),
    grandTotal: Math.max(0, Math.round(netRevenue + vatAmount)),
    estimatedProfit: Math.round(netRevenue - webCost - serviceCostTotal),
  }
}
