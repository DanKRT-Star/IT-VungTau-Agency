import api from './axios'
import type {
  CreatePortalTicketPayload,
  PaginationMeta,
  PortalTicket,
  PortalTicketListParams,
  PortalTicketMessage,
  UpdatePortalTicketPayload,
} from '../types/ticket'

export const portalTicketService = {
  async fetchTickets(
    params: PortalTicketListParams = {}
  ): Promise<{ data: PortalTicket[]; pagination: PaginationMeta }> {
    const res = await api.get('/portal/tickets', { params })
    return {
      data: res.data.data || [],
      pagination: res.data.pagination,
    }
  },

  async getTicketById(id: string): Promise<PortalTicket> {
    const res = await api.get(`/portal/tickets/${id}`)
    return res.data.data
  },

  async createTicket(payload: CreatePortalTicketPayload): Promise<PortalTicket> {
    const res = await api.post('/portal/tickets', payload)
    return res.data.data
  },

  async updateTicket(id: string, payload: UpdatePortalTicketPayload): Promise<PortalTicket> {
    const res = await api.patch(`/portal/tickets/${id}`, payload)
    return res.data.data
  },

  async addMessage(id: string, body: string): Promise<PortalTicketMessage> {
    const res = await api.post(`/portal/tickets/${id}/messages`, { body })
    return res.data.data
  },

  async cancelTicket(id: string, reason = ''): Promise<PortalTicket> {
    const res = await api.post(`/portal/tickets/${id}/cancel`, { reason })
    return res.data.data
  },
}
