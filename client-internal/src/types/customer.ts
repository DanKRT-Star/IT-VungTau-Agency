export type CustomerType = 'individual' | 'business'

// Nhân viên của công ty phụ trách khách hàng
export type SupportStaffRole = 'pm' | 'sales'

export interface SupportStaff {
  _id: string
  displayName: string
  username?: string
  role: string
  /** Nhóm phụ trách tính theo quyền thực tế ('pm' = project.lead, 'sales' = customer.view) */
  supportRole?: SupportStaffRole | null
  phone?: string
  email?: string
}

export interface Customer {
  _id: string
  customerType: CustomerType
  fullName: string
  phone: string
  email: string
  address?: string
  cccd?: string
  taxCode?: string
  representativeName?: string
  representativePhone?: string
  // Tài khoản cổng khách hàng (chỉ có khi đã được cấp)
  username?: string
  portalEnabled?: boolean
  mustChangePassword?: boolean
  lastLoginAt?: string | null
  // Backend populate ra object; khi gửi lên chỉ cần mảng id (1 PM + 1 kinh doanh)
  supportStaffIds?: Array<SupportStaff | string>
  createdAt?: string
}

export type CustomerPayload = Omit<
  Customer,
  '_id' | 'createdAt' | 'supportStaffIds' | 'username' | 'portalEnabled' | 'mustChangePassword' | 'lastLoginAt'
> & {
  supportStaffIds?: string[]
}

export interface GrantCustomerPortalAccountPayload {
  username: string
  password: string
}

export interface ResetCustomerPortalPasswordPayload {
  newPassword: string
}
