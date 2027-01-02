import api from './axios'
import type { KpiConfigResponse, KpiReportScope, KpiTargets, StaffKpi } from '../types/kpi'

const reportPath = (scope: KpiReportScope) => {
  if (scope.type === 'all') return '/auth/users/kpi/export'
  if (scope.type === 'me') return '/auth/me/kpi/export'
  return `/auth/users/${scope.id}/kpi/export`
}

const saveBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export const staffKpiService = {
  async getForStaff(id: string, from: string, to: string) {
    const res = await api.get<{ data: StaffKpi }>(`/auth/users/${id}/kpi`, {
      params: { from, to },
    })
    return res.data.data
  },

  async getMine(from: string, to: string) {
    const res = await api.get<{ data: StaffKpi }>('/auth/me/kpi', { params: { from, to } })
    return res.data.data
  },

  async getConfig() {
    const res = await api.get<{ data: KpiConfigResponse }>('/auth/kpi-config')
    return res.data.data
  },

  async updateConfig(payload: { weights: Record<string, number>; targets: KpiTargets }) {
    const res = await api.put<{ data: KpiConfigResponse }>('/auth/kpi-config', payload)
    return res.data.data
  },

  async closeMonth(month: string, reason?: string) {
    await api.post('/auth/users/kpi/close', { month, reason })
  },

  async downloadReport(scope: KpiReportScope, from: string, to: string, filename: string) {
    const res = await api.get<Blob>(reportPath(scope), {
      params: { from, to },
      responseType: 'blob',
    })
    saveBlob(res.data, filename)
  },
}
