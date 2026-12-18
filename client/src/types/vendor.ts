// Vai trò của người hỗ trợ phía NHÀ CUNG CẤP (không phải nhân sự của công ty)
export type SupporterRole = 'pm' | 'sales'

export interface Vendor {
  _id: string
  name: string
  taxCode: string
  address?: string
  // Đúng 2 người: 1 PM + 1 kinh doanh của nhà cung cấp (backend populate ra object)
  supporterIds?: Array<Supporter | string>
  // Backend populate ra { _id, name, code }; không có nơi nào ghi field này (xem ghi chú backend)
  serviceIds?: Array<{ _id: string; name: string; code: string }>
}

export interface Supporter {
  _id: string
  role?: SupporterRole // người hỗ trợ cũ chưa có vai trò cho tới khi admin bổ sung
  fullName: string
  phone: string
  email: string
  note?: string
  vendors?: Array<{ _id: string; name: string }>
}

export interface VendorPayload {
  name: string
  taxCode: string
  address?: string
  supporterIds?: string[]
}

export type SupporterPayload = Omit<Supporter, '_id' | 'role' | 'vendors'> & { role: SupporterRole }