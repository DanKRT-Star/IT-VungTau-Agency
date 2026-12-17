import api from './axios'
import type { Supporter, Vendor } from '../types/vendor'
import type { BulkDeleteResult, PaginatedResponse } from '../types/pagination'

export interface VendorListParams {
  page?: number
  pageSize?: number
  q?: string
  assignment?: string
}

export interface SupporterListParams {
  page?: number
  pageSize?: number
  q?: string
  assignment?: string
}

export const vendorService = {
  fetchVendors: async (): Promise<Vendor[]> => {
    const res = await api.get('/vendors', { params: { all: true } })
    return res.data.data || []
  },

  fetchVendorsPage: async (params: VendorListParams): Promise<PaginatedResponse<Vendor>> => {
    const res = await api.get('/vendors', { params })
    return {
      data: res.data.data || [],
      pagination: res.data.pagination,
    }
  },

  fetchVendorById: async (id: string): Promise<Vendor> => {
    const res = await api.get(`/vendors/${id}`)
    return res.data.data
  },

  createVendor: async (payload: {
    name: string
    taxCode: string
    address?: string
    supporterId?: string | null
  }): Promise<Vendor> => {
    const res = await api.post('/vendors', payload)
    return res.data.data
  },

  updateVendor: async (id: string, payload: Partial<Vendor>): Promise<Vendor> => {
    const res = await api.put(`/vendors/${id}`, payload)
    return res.data.data
  },

  deleteVendor: async (id: string): Promise<void> => {
    await api.delete(`/vendors/${id}`)
  },

  bulkDeleteVendors: async (ids: string[]): Promise<BulkDeleteResult> => {
    const res = await api.post('/vendors/bulk-delete', { ids })
    return res.data.data
  },

  fetchSupporters: async (): Promise<Supporter[]> => {
    const res = await api.get('/supporters', { params: { all: true } })
    return res.data.data || []
  },

  fetchSupportersPage: async (
    params: SupporterListParams
  ): Promise<PaginatedResponse<Supporter>> => {
    const res = await api.get('/supporters', { params })
    return {
      data: res.data.data || [],
      pagination: res.data.pagination,
    }
  },

  createSupporter: async (payload: Omit<Supporter, '_id'>): Promise<Supporter> => {
    const res = await api.post('/supporters', payload)
    return res.data.data
  },

  updateSupporter: async (
    id: string,
    payload: Partial<Omit<Supporter, '_id'>>
  ): Promise<Supporter> => {
    const res = await api.put(`/supporters/${id}`, payload)
    return res.data.data
  },

  deleteSupporter: async (id: string): Promise<void> => {
    await api.delete(`/supporters/${id}`)
  },

  bulkDeleteSupporters: async (ids: string[]): Promise<BulkDeleteResult> => {
    const res = await api.post('/supporters/bulk-delete', { ids })
    return res.data.data
  },
}