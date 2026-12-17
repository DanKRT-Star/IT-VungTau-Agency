import api from './axios'
import type { BulkDeleteResult, PaginatedResponse } from '../types/pagination'
import type { ServiceCatalog, ServicePackage, ServicePackageItem } from '../types/service'

export interface ServicePackageListParams {
  page?: number
  pageSize?: number
  q?: string
  serviceIds?: string
  vendorId?: string
  unitPeriod?: string
}

export const serviceCatalogService = {
  fetchServices: async (): Promise<ServiceCatalog[]> => {
    const res = await api.get('/services')
    return res.data.data || []
  },

  fetchPackagesPage: async (
    params: ServicePackageListParams
  ): Promise<PaginatedResponse<ServicePackageItem>> => {
    const res = await api.get('/services/packages', { params })
    return {
      data: res.data.data || [],
      pagination: res.data.pagination,
    }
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

  bulkRemovePackages: async (
    items: Array<{ serviceId: string; packageId: string }>
  ): Promise<BulkDeleteResult> => {
    const res = await api.post('/services/packages/bulk-delete', { items })
    return res.data.data
  },
}