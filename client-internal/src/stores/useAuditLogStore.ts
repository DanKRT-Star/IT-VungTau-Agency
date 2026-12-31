import { create } from 'zustand'
import { auditLogService } from '../services/auditLogService'
import { getApiErrorMessage } from '../utils/apiError'
import type { AuditLogPagination } from '../types/auditLog'
import type { AuditLogState } from '../types/store'

const initialPagination: AuditLogPagination = {
  page: 1,
  pageSize: 25,
  total: 0,
  totalPages: 0,
}

let latestRequestId = 0

export const useAuditLogStore = create<AuditLogState>()((set) => ({
  auditLogs: [],
  pagination: initialPagination,
  loading: false,
  error: null,

  reset: () => {
    latestRequestId++
    set({
      auditLogs: [],
      pagination: initialPagination,
      loading: false,
      error: null,
    })
  },

  fetchAuditLogs: async (filters) => {
    const requestId = ++latestRequestId
    try {
      set({ loading: true, error: null })
      const { data: auditLogs, pagination } = await auditLogService.fetchAuditLogs(filters)
      if (requestId !== latestRequestId) return
      set({ auditLogs, pagination, loading: false })
    } catch (error) {
      if (requestId !== latestRequestId) return
      console.error('Lỗi xảy ra khi fetchAuditLogs:', error)
      set({
        loading: false,
        error: getApiErrorMessage(error, 'Lỗi tải nhật ký kiểm toán'),
      })
    }
  },
}))
