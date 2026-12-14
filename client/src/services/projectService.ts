import api from './axios'
import type {
  Project,
  ProjectCreatePayload,
  ProjectStatus,
  ProjectUpdatePayload,
} from '../types/project'

export const projectService = {
  fetchProjects: async (): Promise<Project[]> => {
    const res = await api.get('/projects')
    return res.data.data || []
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

  addProjectMember: async (
    projectId: string,
    payload: { userId: string; role?: 'MEMBER' | 'VIEWER' }
  ): Promise<void> => {
    await api.post(`/projects/${projectId}/members`, payload)
  },

  removeProjectMember: async (projectId: string, memberId: string): Promise<Project> => {
    const res = await api.delete(`/projects/${projectId}/members/${memberId}`)
    return res.data.data
  },

  runExpirationReminders: async (): Promise<string> => {
    const res = await api.post('/projects/reminders/run')
    return res.data.message || 'Đã chạy kiểm tra nhắc hạn'
  },

  // Gia hạn thêm `duration` tháng/năm (theo đơn vị của gói). Trả về dự án đã cập nhật kèm financials
  renewServiceItem: async (
    projectId: string,
    itemId: string,
    payload: { duration: number; reason?: string }
  ): Promise<Project> => {
    const res = await api.post(`/projects/${projectId}/items/${itemId}/renew`, payload)
    return res.data.data
  },

  renewServiceItems: async (
    projectId: string,
    payload: { items: Array<{ itemId: string; duration: number }>; reason?: string }
  ): Promise<Project> => {
    const res = await api.post(`/projects/${projectId}/items/renew`, payload)
    return res.data.data
  },

  // Báo hủy: gói chạy đến hết hạn rồi bị hủy
  cancelServiceItem: async (
    projectId: string,
    itemId: string,
    payload: { reason?: string } = {}
  ): Promise<Project> => {
    const res = await api.post(`/projects/${projectId}/items/${itemId}/cancel`, payload)
    return res.data.data
  },

  undoCancelServiceItem: async (projectId: string, itemId: string): Promise<Project> => {
    const res = await api.post(`/projects/${projectId}/items/${itemId}/undo-cancel`, {})
    return res.data.data
  },
}