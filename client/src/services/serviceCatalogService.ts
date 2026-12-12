import api from './axios'
import type { ServiceCatalog, ServicePackage } from '../types/service'

export const serviceCatalogService = {
  fetchServices: async (): Promise<ServiceCatalog[]> => {
    const res = await api.get('/services')
    return res.data.data || []
  },

  createService: async (payload: Omit<ServiceCatalog, '_id'>): Promise<ServiceCatalog> => {
    const res = await api.post('/services', payload)
    return res.data.data
  },

  deleteService: async (id: string): Promise<void> => {
    await api.delete(`/services/${id}`)
  },

  addPackage: async (serviceId: string, pkg: ServicePackage): Promise<ServiceCatalog> => {
    const res = await api.post(`/services/${serviceId}/packages`, pkg)
    return res.data.data
  },

  updatePackage: async (
    serviceId: string,
    packageId: string,
    pkg: Partial<ServicePackage>
  ): Promise<ServiceCatalog> => {
    const res = await api.put(`/services/${serviceId}/packages/${packageId}`, pkg)
    return res.data.data
  },

  removePackage: async (serviceId: string, packageId: string): Promise<ServiceCatalog> => {
    const res = await api.delete(`/services/${serviceId}/packages/${packageId}`)
    return res.data.data
  },
}