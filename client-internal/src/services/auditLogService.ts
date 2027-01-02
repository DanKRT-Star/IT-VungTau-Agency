import api from './axios'
import type { AuditLog, AuditLogFilters, AuditLogPagination } from '../types/auditLog'

interface AuditLogResponse {
  data: AuditLog[]
  pagination: AuditLogPagination
}

export const auditLogService = {
  fetchAuditLogs: async (filters: AuditLogFilters): Promise<AuditLogResponse> => {
    const res = await api.get('/audit-logs', { params: filters })
    return res.data
  },
}
