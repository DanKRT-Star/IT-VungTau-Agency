import api from './axios'

export interface PortalSearchProject {
  _id: string
  projectName: string
  status: string
  link: string
}

export interface PortalSearchInvoice {
  _id: string
  invoiceNumber: string
  projectName: string
  total: number
  paymentStatus: string
  link: string
}

export interface PortalSearchTicket {
  _id: string
  ticketNumber: string
  title: string
  type: string
  status: string
  link: string
}

export interface PortalSearchResponse {
  projects: PortalSearchProject[]
  invoices: PortalSearchInvoice[]
  tickets: PortalSearchTicket[]
}

export const EMPTY_PORTAL_SEARCH: PortalSearchResponse = {
  projects: [],
  invoices: [],
  tickets: [],
}

export const portalSearchService = {
  async search(q: string, signal?: AbortSignal): Promise<PortalSearchResponse> {
    const res = await api.get('/portal/search', { params: { q }, signal })
    return res.data.data ?? EMPTY_PORTAL_SEARCH
  },
}
