import type { Customer, CustomerType } from '../../../types/customer'
import type { EligibleInvoiceForTicket } from '../../../types/ticket'

export interface ProfileFormState {
  customerType: CustomerType
  fullName: string
  phone: string
  email: string
  address: string
  cccd: string
  taxCode: string
  representativeName: string
  representativePhone: string
}

export interface CatalogItemDraft {
  packageId: string
  duration: number
  packageName?: string
}

export interface CatalogPackageOption {
  serviceName: string
  packageId: string
  packageName: string
  sellingPrice: number
  vatRate: number
  unitPeriod: 'MONTH' | 'YEAR'
}

export const toLocalDateTimeInput = (date = new Date()) => {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`
}

export const isValidHttpUrl = (value: string) => {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export const makeAutoInvoiceTitle = (inv: EligibleInvoiceForTicket) =>
  inv.paymentKind === 'BALANCE'
    ? `Xác nhận thanh toán chênh lệch hóa đơn ${inv.invoiceNumber}`
    : `Xác nhận thanh toán hóa đơn ${inv.invoiceNumber}`

export const fromCustomer = (customer: Customer): ProfileFormState => ({
  customerType: customer.customerType ?? 'individual',
  fullName: customer.fullName ?? '',
  phone: customer.phone ?? '',
  email: customer.email ?? '',
  address: customer.address ?? '',
  cccd: customer.cccd ?? '',
  taxCode: customer.taxCode ?? '',
  representativeName: customer.representativeName ?? '',
  representativePhone: customer.representativePhone ?? '',
})

export const computeProfileDiff = (
  activeProfile: ProfileFormState,
  originalCustomer: Customer
): Record<string, string> => {
  const orig = fromCustomer(originalCustomer)
  const diff: Record<string, string> = {}
  const commonKeys: Array<keyof ProfileFormState> = [
    'customerType',
    'fullName',
    'phone',
    'email',
    'address',
  ]
  for (const k of commonKeys) {
    if (activeProfile[k].trim() !== orig[k].trim()) {
      diff[k] = activeProfile[k].trim()
    }
  }
  if (activeProfile.customerType === 'individual') {
    if (
      activeProfile.customerType !== orig.customerType ||
      activeProfile.cccd.trim() !== orig.cccd.trim()
    ) {
      diff.cccd = activeProfile.cccd.trim()
    }
  } else {
    for (const k of ['taxCode', 'representativeName', 'representativePhone'] as const) {
      if (
        activeProfile.customerType !== orig.customerType ||
        activeProfile[k].trim() !== orig[k].trim()
      ) {
        diff[k] = activeProfile[k].trim()
      }
    }
  }
  return diff
}
