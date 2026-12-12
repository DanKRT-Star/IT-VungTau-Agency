export type CustomerType = 'individual' | 'business'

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
  createdAt?: string
}