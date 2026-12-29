import api from './axios'

export interface GlobalSearchCustomer {
  _id: string
  fullName: string
  phone: string
  customerType: 'individual' | 'business'
  username: string
  link: string
}

export interface GlobalSearchProject {
  _id: string
  projectName: string
  status: string
  customerName: string
  link: string
}

export interface GlobalSearchInvoice {
  _id: string
  invoiceNumber: string
  customerName: string
  projectName: string
  total: number
  paymentStatus: string
  link: string
}

export interface GlobalSearchTicket {
  _id: string
  ticketNumber: string
  title: string
  type: string
  status: string
  link: string
}

export interface GlobalSearchWorkspace {
  _id: string
  name: string
  description: string
  link: string
}

export interface GlobalSearchPackage {
  _id: string
  serviceId: string
  serviceName: string
  packageName: string
  sellingPrice: number
  link: string
}

export interface GlobalSearchVendor {
  _id: string
  name: string
  taxCode: string
  link: string
}

export interface GlobalSearchStaff {
  _id: string
  displayName: string
  username: string
  role: string
  isActive: boolean
  link: string
}

export interface GlobalSearchResponse {
  customers: GlobalSearchCustomer[]
  projects: GlobalSearchProject[]
  invoices: GlobalSearchInvoice[]
  tickets: GlobalSearchTicket[]
  workspaces: GlobalSearchWorkspace[]
  packages: GlobalSearchPackage[]
  vendors: GlobalSearchVendor[]
  staff: GlobalSearchStaff[]
}

export const EMPTY_GLOBAL_SEARCH: GlobalSearchResponse = {
  customers: [],
  projects: [],
  invoices: [],
  tickets: [],
  workspaces: [],
  packages: [],
  vendors: [],
  staff: [],
}

export const searchService = {
  async search(q: string, signal?: AbortSignal): Promise<GlobalSearchResponse> {
    const res = await api.get('/search', { params: { q }, signal })
    return res.data.data ?? EMPTY_GLOBAL_SEARCH
  },
}
