import api from './axios'
import type { BulkDeleteResult, PaginatedResponse } from '../types/pagination'
import type {
  AddServiceItemsPayload,
  Project,
  ProjectCreatePayload,
  ProjectStatus,
  ProjectUpdatePayload,
} from '../types/project'

export interface ProjectListParams {
  page?: number
  pageSize?: number
  q?: string
  status?: string
  customerId?: string
}

export const projectService = {
  fetchProjects: async (): Promise<Project[]> => {
    const res = await api.get('/projects', { params: { all: true } })
    return res.data.data || []
  },

  fetchProjectsPage: async (
    params: ProjectListParams
  ): Promise<PaginatedResponse<Project>> => {
    const res = await api.get('/projects', { params })
    return {
      data: res.data.data || [],
      pagination: res.data.pagination,
    }
  },

  fetchProjectById: async (id: string): Promise<Project> => {
    const res = await api.get(`/projects/${id}`)
    return res.data.data
  },

  createProject: async (payload: ProjectCreatePayload): Promise<Project> => {
    const res = await api.post('/projects', payload)
    return res.data.data
  },

  updateProject: async (
    id: string,
    payload: ProjectUpdatePayload
  ): Promise<Project> => {
    const res = await api.put(`/projects/${id}`, payload)
    return res.data.data
  },

  updateProjectStatus: async (
    projectId: string,
    payload: { status: ProjectStatus; reason?: string }
  ): Promise<{ projectId: string; status: ProjectStatus; completedAt: string | null }> => {
    const res = await api.patch(`/projects/${projectId}/status`, payload)
    return res.data.data
  },

  updateProjectDeadline: async (
    projectId: string,
    deadline: string | null
  ): Promise<{ projectId: string; deadline: string | null }> => {
    const res = await api.patch(`/projects/${projectId}/deadline`, { deadline })
    return res.data.data
  },

  deleteProject: async (id: string): Promise<void> => {
    await api.delete(`/projects/${id}`)
  },

  bulkDeleteProjects: async (ids: string[]): Promise<BulkDeleteResult> => {
    const res = await api.post('/projects/bulk-delete', { ids })
    return res.data.data
  },

  runExpirationReminders: async (): Promise<string> => {
    const res = await api.post('/projects/reminders/run')
    return res.data.message || 'Đã chạy kiểm tra nhắc hạn'
  },

  addServiceItems: async (
    projectId: string,
    payload: AddServiceItemsPayload
  ): Promise<Project> => {
    const res = await api.post(`/projects/${projectId}/items`, payload)
    return res.data.data
  },

  // Gia hạn thêm `duration` tháng/năm (theo đơn vị của gói). Trả về dự án đã cập nhật kèm financials
  renewServiceItem: async (
    projectId: string,
    itemId: string,
    payload: {
      duration: number
      reason?: string
      ticketId?: string
      overrideTicket?: boolean
      overrideReason?: string
    }
  ): Promise<Project> => {
    const res = await api.post(`/projects/${projectId}/items/${itemId}/renew`, payload)
    return res.data.data
  },

  // Xóa lần gia hạn gần nhất của một gói: trả hạn gói, sổ cái và hóa đơn về trước lần gia hạn đó
  removeItemRenewal: async (
    projectId: string,
    itemId: string,
    renewalId: string,
    payload: { reason?: string } = {}
  ): Promise<Project> => {
    const res = await api.delete(
      `/projects/${projectId}/items/${itemId}/renewals/${renewalId}`,
      { data: payload }
    )
    return res.data.data
  },

  renewServiceItems: async (
    projectId: string,
    payload: {
      items: Array<{ itemId: string; duration: number }>
      reason?: string
      ticketId?: string
      overrideTicket?: boolean
      overrideReason?: string
    }
  ): Promise<Project> => {
    const res = await api.post(`/projects/${projectId}/items/renew`, payload)
    return res.data.data
  },

  // Báo hủy: gói chạy đến hết hạn rồi bị hủy
  cancelServiceItem: async (
    projectId: string,
    itemId: string,
    payload: {
      reason?: string
      ticketId?: string
      overrideTicket?: boolean
      overrideReason?: string
    } = {}
  ): Promise<Project> => {
    const res = await api.post(`/projects/${projectId}/items/${itemId}/cancel`, payload)
    return res.data.data
  },

  undoCancelServiceItem: async (
    projectId: string,
    itemId: string,
    payload: {
      reason?: string
      ticketId?: string
      overrideTicket?: boolean
      overrideReason?: string
    } = {}
  ): Promise<Project> => {
    const res = await api.post(`/projects/${projectId}/items/${itemId}/undo-cancel`, payload)
    return res.data.data
  },
}