export interface Vendor {
  _id: string
  name: string
  taxCode: string
  address?: string
  supporterId?: Supporter | string | null
  // Backend populate ra { _id, name, code }; không có nơi nào ghi field này (xem ghi chú backend)
  serviceIds?: Array<{ _id: string; name: string; code: string }>
}

export interface Supporter {
  _id: string
  fullName: string
  phone: string
  email: string
  note?: string
  vendors?: Array<{ _id: string; name: string }>
}