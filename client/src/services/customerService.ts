import api from './axios'
import type { Customer, SupportStaff } from '../types/customer'
import type { BulkDeleteResult, PaginatedResponse } from '../types/pagination'

export interface CustomerListParams {
  page?: number
  pageSize?: number
  q?: string
  customerType?: string
  addressStatus?: string
}

// Nhân viên đang hoạt động đã tách sẵn theo vai trò để form không thể chọn nhầm PM vào ô kinh doanh và ngược lại
export interface SupportStaffOptions {
  pm: SupportStaff[]
  sales: SupportStaff[]
}

export const customerService = {
  fetchSupportStaffOptions: async (): Promise<SupportStaffOptions> => {
    const res = await api.get('/customers/support-staff')
    return { pm: res.data.data?.pm ?? [], sales: res.data.data?.sales ?? [] }
  },

  fetchCustomers: async (): Promise<Customer[]> => {
    const res = await api.get('/customers', { params: { all: true } })
    return res.data.data || []
  },

  fetchCustomersPage: async (
    params: CustomerListParams
  ): Promise<PaginatedResponse<Customer>> => {
    const res = await api.get('/customers', { params })
    return {
      data: res.data.data || [],
      pagination: res.data.pagination,
    }
  },

  getCustomerById: async (id: string): Promise<Customer> => {
    const res = await api.get(`/customers/${id}`)
    return res.data.data
  },

  createCustomer: async (payload: Omit<Customer, '_id'>): Promise<Customer> => {
    const res = await api.post('/customers', payload)
    return res.data.data
  },

  updateCustomer: async (
    id: string,
    payload: Partial<Omit<Customer, '_id'>>
  ): Promise<Customer> => {
    const res = await api.put(`/customers/${id}`, payload)
    return res.data.data
  },

  deleteCustomer: async (id: string): Promise<void> => {
    await api.delete(`/customers/${id}`)
  },

  bulkDeleteCustomers: async (ids: string[]): Promise<BulkDeleteResult> => {
    const res = await api.post('/customers/bulk-delete', { ids })
    return res.data.data
  },
}