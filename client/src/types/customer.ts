export type CustomerType = 'individual' | 'business'

// Nhân viên của công ty phụ trách khách hàng
export type SupportStaffRole = 'pm' | 'sales'

export interface SupportStaff {
  _id: string
  displayName: string
  username?: string
  role: SupportStaffRole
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
  // Backend populate ra object; khi gửi lên chỉ cần mảng id (1 PM + 1 kinh doanh)
  supportStaffIds?: Array<SupportStaff | string>
  createdAt?: string
}

export type CustomerPayload = Omit<Customer, '_id' | 'createdAt' | 'supportStaffIds'> & {
  supportStaffIds?: string[]
}