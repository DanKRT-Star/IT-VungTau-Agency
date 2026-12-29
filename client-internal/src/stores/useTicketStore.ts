import { create } from 'zustand'
import { toast } from 'sonner'
import { ticketService } from '../services/ticketService'
import { createInitialPagination } from '../types/pagination'
import type { TicketState } from '../types/store'
import type { TicketListParams } from '../types/ticket'
import { getApiErrorMessage } from '../utils/apiError'

let latestTicketPageRequestId = 0

export const useTicketStore = create<TicketState>()((set, get) => ({
  paginatedTickets: [],
  pagination: createInitialPagination(),
  lastPageParams: null,
  selectedTicket: null,
  loading: false,
  listLoading: false,
  submitting: false,
  error: null,

  clearError: () => set({ error: null }),

  reset: () => {
    latestTicketPageRequestId++
    set({
      paginatedTickets: [],
      pagination: createInitialPagination(),
      lastPageParams: null,
      selectedTicket: null,
      loading: false,
      listLoading: false,
      submitting: false,
      error: null,
    })
  },

  fetchTicketsPage: async (params: TicketListParams = {}) => {
    const requestId = ++latestTicketPageRequestId
    try {
      set({ listLoading: true, error: null, lastPageParams: params })
      const { data: paginatedTickets, pagination } = await ticketService.fetchTicketsPage(params)
      if (requestId !== latestTicketPageRequestId) return
      set({ paginatedTickets, pagination, listLoading: false })
    } catch (error) {
      if (requestId !== latestTicketPageRequestId) return
      set({
        listLoading: false,
        error: getApiErrorMessage(error, 'Không tải được danh sách ticket'),
      })
    }
  },

  fetchTicketById: async (id) => {
    try {
      set({ loading: true, error: null })
      const ticket = await ticketService.getTicketById(id)
      set({ selectedTicket: ticket, loading: false })
      return ticket
    } catch (error) {
      set({
        loading: false,
        error: getApiErrorMessage(error, 'Không tải được chi tiết ticket'),
      })
      return null
    }
  },

  createTicket: async (payload) => {
    try {
      set({ submitting: true, error: null })
      const created = await ticketService.createTicket(payload)
      set({ submitting: false })
      const lastParams = get().lastPageParams
      if (lastParams) {
        await get().fetchTicketsPage({ ...lastParams, page: 1 })
      }
      toast.success(`Đã tạo ticket ${created.ticketNumber}`)
      return created
    } catch (error) {
      const message = getApiErrorMessage(error, 'Không thể tạo ticket')
      set({ submitting: false, error: message })
      toast.error(message)
      return null
    }
  },

  updateTicketStatus: async (id, payload) => {
    try {
      set({ submitting: true, error: null })
      const updated = await ticketService.updateTicketStatus(id, payload)
      set((state) => ({
        selectedTicket:
          state.selectedTicket?._id === id
            ? { ...state.selectedTicket, ...updated }
            : state.selectedTicket,
        paginatedTickets: state.paginatedTickets.map((t) =>
          t._id === id ? { ...t, ...updated } : t
        ),
        submitting: false,
      }))
      toast.success('Đã cập nhật trạng thái ticket')
      return updated
    } catch (error) {
      const message = getApiErrorMessage(error, 'Không thể cập nhật trạng thái ticket')
      set({ submitting: false, error: message })
      toast.error(message)
      return null
    }
  },

  addMessage: async (id, payload) => {
    try {
      set({ submitting: true, error: null })
      const message = await ticketService.addMessage(id, payload)
      set((state) => {
        if (!state.selectedTicket || state.selectedTicket._id !== id) {
          return { submitting: false }
        }
        return {
          submitting: false,
          selectedTicket: {
            ...state.selectedTicket,
            lastActivityAt: message.createdAt,
            messages: [...(state.selectedTicket.messages ?? []), message],
          },
        }
      })
      toast.success(payload.isInternalNote ? 'Đã thêm ghi chú nội bộ' : 'Đã gửi phản hồi')
      return message
    } catch (error) {
      const message = getApiErrorMessage(error, 'Không thể gửi tin nhắn')
      set({ submitting: false, error: message })
      toast.error(message)
      return null
    }
  },
}))
