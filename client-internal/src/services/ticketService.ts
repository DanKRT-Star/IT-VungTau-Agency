import api from './axios'
import type { PaginatedResponse } from '../types/pagination'
import type {
  CreateStaffTicketPayload,
  EligibleInvoiceForTicket,
  TicketItem,
  TicketListParams,
  TicketMessageItem,
  UpdateTicketStatusPayload,
} from '../types/ticket'

export const ticketService = {
  fetchTicketConfig: async (): Promise<{ requireServiceTicket: boolean }> => {
    const res = await api.get('/tickets/config')
    return res.data.data
  },

  fetchEligibleTickets: async (params: {
    type: TicketListParams['type']
    customerId?: string
    projectId?: string
    action?: 'CANCEL' | 'UNDO_CANCEL'
  }): Promise<TicketItem[]> => {
    const res = await api.get('/tickets', {
      params: {
        page: 1,
        pageSize: 100,
        status: 'APPROVED',
        unused: true,
        ...params,
      },
    })
    return res.data.data || []
  },

  fetchEligibleInvoices: async (customerId: string): Promise<EligibleInvoiceForTicket[]> => {
    const res = await api.get('/tickets/eligible-invoices', { params: { customerId } })
    return res.data.data || []
  },

  fetchTicketsPage: async (params: TicketListParams): Promise<PaginatedResponse<TicketItem>> => {
    const res = await api.get('/tickets', { params })
    return {
      data: res.data.data || [],
      pagination: res.data.pagination,
    }
  },

  getTicketById: async (id: string): Promise<TicketItem> => {
    const res = await api.get(`/tickets/${id}`)
    return res.data.data
  },

  createTicket: async (payload: CreateStaffTicketPayload): Promise<TicketItem> => {
    const res = await api.post('/tickets', payload)
    return res.data.data
  },

  updateTicketStatus: async (
    id: string,
    payload: UpdateTicketStatusPayload
  ): Promise<TicketItem> => {
    const res = await api.patch(`/tickets/${id}/status`, payload)
    return res.data.data
  },

  addMessage: async (
    id: string,
    payload: { body: string; isInternalNote?: boolean }
  ): Promise<TicketMessageItem> => {
    const res = await api.post(`/tickets/${id}/messages`, payload)
    return res.data.data
  },
}
