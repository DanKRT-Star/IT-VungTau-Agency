import api from './axios'
import type { Customer } from '../types/customer'

export const customerService = {
  fetchCustomers: async (): Promise<Customer[]> => {
    const res = await api.get('/customers')
    return res.data.data || []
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
}