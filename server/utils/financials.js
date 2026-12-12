const num = (v) => Number(v || 0)
const idOf = (v) => (v && typeof v === 'object' && v._id ? v._id : v || null)

export const itemLines = (item) => {
  const lines = [
    {
      kind: 'sale',
      date: item.startDate,
      revenue: num(item.sellingPrice) * num(item.duration || 1),
      cost: num(item.costPrice) * num(item.duration || 1),
      vatRate: num(item.vatRate),
    },
  ]
  for (const r of item.renewals || []) {
    lines.push({
      kind: 'renewal',
      date: r.renewedAt,
      revenue: num(r.sellingPrice) * num(r.duration),
      cost: num(r.costPrice) * num(r.duration),
      vatRate: num(r.vatRate),
    })
  }
  return lines
}

export const calculateInvoiceGrossTotal = (lines) =>
  lines.reduce(
    (sum, line) => sum + num(line.revenue) * (1 + num(line.vatRate) / 100),
    0
  )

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
    const lineGross = revenue * (1 + vatRate / 100)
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

const initialSaleLines = (project) => [
  {
    lineId: 'web',
    kind: 'WEB',
    packageName: 'Phí làm web',
    revenue: num(project.websiteDevFee),
    cost: num(project.websiteDevCost),
    vatRate: 0,
  },
  ...(project.serviceItems || []).map((item) => ({
    lineId: String(item._id || `item-${item.packageName}`),
    serviceItemId: idOf(item._id),
    kind: 'SERVICE',
    serviceId: idOf(item.serviceId),
    vendorId: idOf(item.vendorId),
    packageId: idOf(item.packageId),
    packageName: item.packageName,
    revenue: num(item.sellingPrice) * num(item.duration || 1),
    cost: num(item.costPrice) * num(item.duration || 1),
    vatRate: num(item.vatRate),
  })),
]

export const calculateProjectInvoiceGrossTotal = (project) =>
  calculateInvoiceGrossTotal(initialSaleLines(project))

const financialEventLine = (line) => ({
  ...line,
  grossRevenue: line.revenue,
  revenue: line.revenue - line.discountExVat,
})

export const createInitialSaleEvent = (project, occurredAt = project.createdAt || new Date()) => {
  const allocation = allocateInvoiceDiscount(
    initialSaleLines(project),
    project.discount
  )
  return {
    eventType: 'SALE',
    isInitial: true,
    occurredAt,
    customerId: idOf(project.customerId),
    lines: allocation.lines.map(financialEventLine),
  }
}

export const createServiceSaleEvent = (item, customerId, occurredAt = new Date()) => {
  const line = {
    lineId: String(item._id || `item-${item.packageName}`),
    serviceItemId: idOf(item._id),
    kind: 'SERVICE',
    serviceId: idOf(item.serviceId),
    vendorId: idOf(item.vendorId),
    packageId: idOf(item.packageId),
    packageName: item.packageName,
    revenue: num(item.sellingPrice) * num(item.duration || 1),
    cost: num(item.costPrice) * num(item.duration || 1),
    vatRate: num(item.vatRate),
    discountGross: 0,
    discountExVat: 0,
    discountVat: 0,
  }
  return {
    eventType: 'SALE',
    isInitial: false,
    occurredAt,
    customerId: idOf(customerId),
    serviceItemId: idOf(item._id),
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
    const allocation = allocateInvoiceDiscount(beforeLines, Math.abs(discountChange))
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
      line.grossRevenue !== 0 ||
      line.revenue !== 0 ||
      line.cost !== 0 ||
      line.discountGross !== 0
  )
  if (lines.length === 0) return null

  return {
    eventType: 'ADJUSTMENT',
    isInitial: false,
    occurredAt,
    customerId: idOf(before.customerId),
    lines,
  }
}

export const createRenewalEvent = (item, renewal, customerId) => {
  const line = {
    lineId: `${String(item._id)}:renewal:${String(renewal._id || renewal.renewedAt)}`,
    serviceItemId: idOf(item._id),
    kind: 'SERVICE',
    serviceId: idOf(item.serviceId),
    vendorId: idOf(item.vendorId),
    packageId: idOf(item.packageId),
    packageName: item.packageName,
    revenue: num(renewal.sellingPrice) * num(renewal.duration),
    cost: num(renewal.costPrice) * num(renewal.duration),
    vatRate: num(renewal.vatRate),
    discountGross: 0,
    discountExVat: 0,
    discountVat: 0,
  }
  return {
    eventType: 'RENEWAL',
    isInitial: false,
    occurredAt: renewal.renewedAt,
    customerId: idOf(customerId),
    serviceItemId: idOf(item._id),
    previousEndDate: renewal.previousEndDate,
    serviceId: idOf(item.serviceId),
    vendorId: idOf(item.vendorId),
    packageName: item.packageName,
    lines: [financialEventLine(line)],
  }
}

export const createChurnEvent = (item, customerId, occurredAt = item.endDate) => ({
  eventType: 'CHURN',
  isInitial: false,
  occurredAt,
  customerId: idOf(customerId),
  serviceItemId: idOf(item._id),
  previousEndDate: item.endDate,
  serviceId: idOf(item.serviceId),
  vendorId: idOf(item.vendorId),
  packageName: item.packageName,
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
  const initialLines = [
    {
      kind: 'WEB',
      revenue: num(websiteDevFee),
      cost: num(websiteDevCost),
      vatRate: 0,
    },
    ...serviceItems.map((item) => ({
      kind: 'SERVICE',
      revenue: num(item.sellingPrice) * num(item.duration || 1),
      cost: num(item.costPrice) * num(item.duration || 1),
      vatRate: num(item.vatRate),
    })),
  ]
  const allocation = allocateInvoiceDiscount(initialLines, discount)
  const saleServices = allocation.lines.filter((line) => line.kind === 'SERVICE')
  const serviceRevenue = saleServices.reduce(
    (sum, line) => sum + line.revenue - line.discountExVat,
    0
  )
  const webDiscountExVat =
    allocation.lines.find((line) => line.kind === 'WEB')?.discountExVat || 0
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
      const revenue = num(renewal.sellingPrice) * num(renewal.duration)
      renewalRevenue += revenue
      renewalCost += num(renewal.costPrice) * num(renewal.duration)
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
