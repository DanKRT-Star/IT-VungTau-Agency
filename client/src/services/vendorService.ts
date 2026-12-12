import api from './axios'
import type { Supporter, Vendor } from '../types/vendor'

export const vendorService = {
  fetchVendors: async (): Promise<Vendor[]> => {
    const res = await api.get('/vendors')
    return res.data.data || []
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

  fetchSupporters: async (): Promise<Supporter[]> => {
    const res = await api.get('/supporters')
    return res.data.data || []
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
}