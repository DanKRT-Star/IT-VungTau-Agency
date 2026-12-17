import api from './axios'
import type { BulkDeleteResult, PaginatedResponse } from '../types/pagination'
import type {
  BulkAddMembersResult,
  WorkspaceBoard,
  WorkspaceCreatePayload,
  WorkspaceMemberItem,
  WorkspaceMemberRole,
  WorkspaceMeta,
  WorkspaceUpdatePayload,
} from '../types/workspace'

export interface WorkspaceListParams {
  page?: number
  pageSize?: number
  q?: string
  status?: string
  projectId?: string
}

export const workspaceService = {
  fetchWorkspaces: async (projectId?: string): Promise<WorkspaceBoard[]> => {
    const res = await api.get('/workspace', {
      params: { ...(projectId ? { projectId } : {}), all: true },
    })
    return res.data.data || []
  },

  fetchWorkspacesPage: async (
    params: WorkspaceListParams
  ): Promise<PaginatedResponse<WorkspaceBoard>> => {
    const res = await api.get('/workspace', { params })
    return {
      data: res.data.data || [],
      pagination: res.data.pagination,
    }
  },

  fetchWorkspaceById: async (workspaceId: string): Promise<WorkspaceMeta> => {
    const res = await api.get(`/workspace/${workspaceId}`)
    return res.data.data
  },

  createWorkspace: async (payload: WorkspaceCreatePayload): Promise<WorkspaceMeta> => {
    const res = await api.post('/workspace', payload)
    return res.data.data
  },

  updateWorkspace: async (
    workspaceId: string,
    payload: WorkspaceUpdatePayload
  ): Promise<WorkspaceMeta> => {
    const res = await api.patch(`/workspace/${workspaceId}`, payload)
    return res.data.data
  },

  archiveWorkspace: async (workspaceId: string): Promise<void> => {
    await api.delete(`/workspace/${workspaceId}`)
  },

  bulkArchiveWorkspaces: async (ids: string[]): Promise<BulkDeleteResult> => {
    const res = await api.post('/workspace/bulk-archive', { ids })
    return res.data.data
  },

  linkProject: async (workspaceId: string, projectId: string): Promise<WorkspaceMeta> => {
    const res = await api.put(`/workspace/${workspaceId}/project`, { projectId })
    return res.data.data
  },

  unlinkProject: async (workspaceId: string): Promise<WorkspaceMeta> => {
    const res = await api.delete(`/workspace/${workspaceId}/project`)
    return res.data.data
  },

  listMembers: async (workspaceId: string): Promise<WorkspaceMemberItem[]> => {
    const res = await api.get(`/workspace/${workspaceId}/members`)
    return res.data.data || []
  },

  addMember: async (
    workspaceId: string,
    payload: { userId: string; role?: WorkspaceMemberRole }
  ): Promise<WorkspaceMemberItem[]> => {
    const res = await api.post(`/workspace/${workspaceId}/members`, payload)
    return res.data.data || []
  },

  addMembersBulk: async (
    workspaceId: string,
    members: { userId: string; role?: WorkspaceMemberRole }[]
  ): Promise<BulkAddMembersResult> => {
    const res = await api.post(`/workspace/${workspaceId}/members/bulk`, { members })
    return res.data.data
  },

  updateMemberRole: async (
    workspaceId: string,
    memberId: string,
    role: WorkspaceMemberRole
  ): Promise<WorkspaceMemberItem[]> => {
    const res = await api.patch(`/workspace/${workspaceId}/members/${memberId}`, { role })
    return res.data.data || []
  },

  removeMember: async (
    workspaceId: string,
    memberId: string
  ): Promise<WorkspaceMemberItem[]> => {
    const res = await api.delete(`/workspace/${workspaceId}/members/${memberId}`)
    return res.data.data || []
  },
}
