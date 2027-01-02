import type { Customer, SupportStaff } from '../types/customer'
import type { Supporter, SupporterRole, Vendor } from '../types/vendor'

export const SUPPORT_ROLE_LABELS: Record<SupporterRole, string> = {
  pm: 'PM',
  sales: 'Kinh doanh',
}

// PM + nhân viên kinh doanh (của công ty) phụ trách khách hàng
export const getCustomerSupportStaff = (customer: Customer) => {
  const list = (customer.supportStaffIds ?? []).filter(
    (item): item is SupportStaff => typeof item === 'object' && item !== null
  )
  return {
    pm: list.find((s) => (s.supportRole ?? s.role) === 'pm') ?? null,
    sales: list.find((s) => (s.supportRole ?? s.role) === 'sales') ?? null,
  }
}

export const supporterIdOf = (item: Supporter | string) =>
  typeof item === 'object' && item !== null ? item._id : item

// PM + kinh doanh phía nhà cung cấp. `all` dùng để tra khi backend chỉ trả id chưa populate
export const getVendorSupporters = (vendor: Vendor, all: Supporter[] = []) => {
  const resolved = (vendor.supporterIds ?? [])
    .map((item) =>
      typeof item === 'object' && item !== null ? item : all.find((s) => s._id === item)
    )
    .filter((s): s is Supporter => Boolean(s))
  return {
    pm: resolved.find((s) => s.role === 'pm') ?? null,
    sales: resolved.find((s) => s.role === 'sales') ?? null,
  }
}

export const buildSupportStaffIds = (pmId: string, salesId: string) =>
  [pmId, salesId].filter(Boolean)

export const getCustomerSupportStaffIds = (customer: Customer) => {
  const { pm, sales } = getCustomerSupportStaff(customer)
  return { pmId: pm?._id ?? '', salesId: sales?._id ?? '' }
}