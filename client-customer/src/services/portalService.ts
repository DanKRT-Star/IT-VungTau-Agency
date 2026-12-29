import api from './axios'
import type {
  PortalCatalogService,
  PortalProject,
  PortalServicesResponse,
} from '../types/portal'

export interface PortalServicesQuery {
  q?: string
  status?: string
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
}
