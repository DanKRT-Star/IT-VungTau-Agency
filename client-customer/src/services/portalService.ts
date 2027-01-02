import api from './axios'
import type {
  PortalCatalogService,
  PortalProject,
  PortalReview,
  PortalServicesResponse,
} from '../types/portal'

export interface PortalServicesQuery {
  q?: string
  status?: string
}

export interface SubmitReviewPayload {
  targetType: 'PROJECT' | 'TICKET'
  targetId: string
  resultRating: number
  staffRating?: number | null
  supportStaffRating?: number | null
  tags?: string[]
  comment?: string
  allowPublicQuote?: boolean
}

export const portalService = {
  async fetchServices(params: PortalServicesQuery = {}): Promise<PortalServicesResponse> {
    const res = await api.get('/portal/services', { params })
    return res.data.data
  },

  async fetchProjectById(id: string): Promise<PortalProject> {
    const res = await api.get(`/portal/projects/${id}`)
    return res.data.data
  },

  async fetchCatalog(): Promise<PortalCatalogService[]> {
    const res = await api.get('/portal/catalog')
    return res.data.data || []
  },

  async acceptProject(id: string): Promise<PortalProject> {
    const res = await api.post(`/portal/projects/${id}/accept`)
    return res.data.data
  },

  async requestProjectRevision(
    id: string,
    note: string
  ): Promise<{ ticketId: string; ticketNumber: string }> {
    const res = await api.post(`/portal/projects/${id}/request-revision`, { note })
    return res.data.data
  },

  async submitReview(payload: SubmitReviewPayload): Promise<PortalReview> {
    const res = await api.post('/portal/reviews', payload)
    return res.data.data
  },
}
