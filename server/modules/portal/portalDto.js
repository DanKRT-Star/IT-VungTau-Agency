import { toIdString } from '#utils/ids.js'
import { pickRenewalPricing } from '#domain/renewalPricing.js'

const STAFF_ROLES_VISIBLE_TO_CUSTOMER = new Set(['pm', 'sales'])

export const toPortalCustomer = (customer) => {
  if (!customer) return null
  const plain = typeof customer.toObject === 'function' ? customer.toObject() : customer
  const supportStaff = (plain.supportStaffIds || [])
    .filter((staff) => staff && typeof staff === 'object' && STAFF_ROLES_VISIBLE_TO_CUSTOMER.has(staff.role))
    .map((staff) => ({
      _id: staff._id,
      displayName: staff.displayName,
      role: staff.role,
      phone: staff.phone || '',
      email: staff.email || '',
    }))

  const base = {
    _id: plain._id,
    username: plain.username || '',
    customerType: plain.customerType,
    fullName: plain.fullName,
    phone: plain.phone,
    email: plain.email,
    address: plain.address || '',
    portalEnabled: Boolean(plain.portalEnabled),
    twoFactorEnabled: plain.twoFactorEnabled !== false,
    mustChangePassword: Boolean(plain.mustChangePassword),
    lastLoginAt: plain.lastLoginAt || null,
    supportStaff,
  }

  if (plain.customerType === 'business') {
    return {
      ...base,
      taxCode: plain.taxCode || '',
      representativeName: plain.representativeName || '',
      representativePhone: plain.representativePhone || '',
    }
  }

  return {
    ...base,
    cccd: plain.cccd || '',
  }
}

export const toPortalRenewalDto = (renewal) => ({
  _id: renewal._id,
  duration: renewal.duration,
  durationUnit: renewal.durationUnit,
  sellingPrice: renewal.sellingPrice,
  vatRate: renewal.vatRate,
  renewedAt: renewal.renewedAt,
  previousEndDate: renewal.previousEndDate ?? null,
  newEndDate: renewal.newEndDate ?? null,
})

export const toPortalServiceItemDto = (item, packagesByService = new Map()) => {
  const service =
    item.serviceId && typeof item.serviceId === 'object'
      ? {
          _id: item.serviceId._id,
          name: item.serviceId.name,
          code: item.serviceId.code,
        }
      : null

  const renewalPricing = pickRenewalPricing(
    item,
    packagesByService.get(toIdString(item.serviceId))
  )

  return {
    _id: item._id,
    service,
    packageId: item.packageId ?? null,
    packageName: item.packageName,
    duration: item.duration,
    durationUnit: item.durationUnit,
    sellingPrice: item.sellingPrice,
    vatRate: item.vatRate,
    isInitial: item.isInitial !== false,
    startDate: item.startDate,
    endDate: item.endDate,
    status: item.status,
    cancelAtEnd: Boolean(item.cancelAtEnd),
    cancelRequestedAt: item.cancelRequestedAt ?? null,
    cancelReason: item.cancelReason || '',
    renewals: (item.renewals || []).map(toPortalRenewalDto),
    // Chỉ trả giá bán & VAT hiện hành, tuyệt đối không trả giá vốn hay nhà cung cấp
    renewalPricing: {
      sellingPrice: renewalPricing.sellingPrice,
      vatRate: renewalPricing.vatRate,
      source: renewalPricing.source,
    },
  }
}

export const toPortalProjectDto = (projectWithFinancials, packagesByService = new Map()) => {
  const lead =
    projectWithFinancials.leadId && typeof projectWithFinancials.leadId === 'object'
      ? {
          _id: projectWithFinancials.leadId._id,
          displayName: projectWithFinancials.leadId.displayName,
          phone: projectWithFinancials.leadId.phone || '',
        }
      : null

  const fin = projectWithFinancials.financials || {}

  return {
    _id: projectWithFinancials._id,
    projectName: projectWithFinancials.projectName,
    status: projectWithFinancials.status,
    deadline: projectWithFinancials.deadline ?? null,
    completedAt: projectWithFinancials.completedAt ?? null,
    createdAt: projectWithFinancials.createdAt,
    updatedAt: projectWithFinancials.updatedAt,
    lead,
    websiteDevFee: projectWithFinancials.websiteDevFee ?? 0,
    discount: projectWithFinancials.discount ?? 0,
    pricingSummary: {
      serviceSellingTotal: fin.serviceSellingTotal ?? 0,
      serviceSellingExVat: fin.serviceSellingExVat ?? 0,
      vatAmount: fin.vatAmount ?? 0,
      discountExVat: fin.discountExVat ?? 0,
      discountVat: fin.discountVat ?? 0,
      grandTotal: fin.grandTotal ?? 0,
    },
    serviceItems: (projectWithFinancials.serviceItems || []).map((item) =>
      toPortalServiceItemDto(item, packagesByService)
    ),
  }
}

export const toPortalInvoiceAdjustmentDto = (adj) => ({
  _id: adj._id,
  adjustmentNumber: adj.adjustmentNumber,
  issuedAt: adj.issuedAt,
  reason: adj.reason || '',
  delta: { total: Number(adj.delta?.total ?? 0) },
})

// Không trả createdBy (ID / tên nhân sự nội bộ) hay reversalOf ra cổng khách hàng
export const toPortalInvoiceSettlementDto = (settlement) => ({
  _id: settlement._id,
  amount: Number(settlement.amount ?? 0),
  note: settlement.note || '',
  createdAt: settlement.createdAt,
})

// Tuyệt đối không trả leadId, settlementSeq, statusBeforeVoid ra cổng khách hàng
export const toPortalInvoiceDto = (invoice, { balance = 0, pendingPaymentTicket = null } = {}) => ({
  _id: invoice._id,
  invoiceNumber: invoice.invoiceNumber,
  projectId: invoice.projectId,
  projectName: invoice.projectName,
  sourceType: invoice.sourceType,
  issuedAt: invoice.issuedAt,
  customerName: invoice.customerName,
  customerPhone: invoice.customerPhone || '',
  customerEmail: invoice.customerEmail || '',
  customerAddress: invoice.customerAddress || '',
  items: (invoice.items || []).map((item) => ({
    description: item.description,
    quantity: Number(item.quantity ?? 0),
    unit: item.unit || 'gói',
    unitPrice: Number(item.unitPrice ?? 0),
    vatRate: Number(item.vatRate ?? 0),
    subtotal: Number(item.subtotal ?? 0),
    discountAmount: Number(item.discountAmount ?? 0),
    vatAmount: Number(item.vatAmount ?? 0),
    total: Number(item.total ?? 0),
    periodStart: item.periodStart ?? null,
    periodEnd: item.periodEnd ?? null,
  })),
  subtotal: Number(invoice.subtotal ?? 0),
  discountAmount: Number(invoice.discountAmount ?? 0),
  vatAmount: Number(invoice.vatAmount ?? 0),
  total: Number(invoice.total ?? 0),
  paymentStatus: invoice.paymentStatus,
  paidAt: invoice.paidAt ?? null,
  createdAt: invoice.createdAt,
  balance: Number(balance ?? 0),
  // Chỉ trả loại hành động chờ thực thi, tuyệt đối không trả pendingAction.items (chứa costPrice / vendorId)
  pendingActionType:
    invoice.pendingAction?.type === 'SERVICE_RENEW' || invoice.pendingAction?.type === 'SERVICE_ADD'
      ? invoice.pendingAction.type
      : null,
  pendingActionApplied: Boolean(invoice.appliedAt),
  pendingPaymentTicket: pendingPaymentTicket
    ? {
        _id: pendingPaymentTicket._id,
        ticketNumber: pendingPaymentTicket.ticketNumber,
        status: pendingPaymentTicket.status,
      }
    : null,
})
