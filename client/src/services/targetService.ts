import api from './axios'
import type {
  CreateRecurringTargetPayload,
  CreateTargetLogPayload,
  RecurringTargetItem,
  TargetAssigneeUser,
  TargetFrequency,
  TargetListResponse,
  TargetLogItem,
  UpdateRecurringTargetPayload,
} from '../types/target'

export const targetService = {
  listTargets: async (
    frequency: TargetFrequency = 'WEEKLY',
    period?: string
  ): Promise<TargetListResponse> => {
    const res = await api.get('/workspace/targets', {
      params: { frequency, ...(period ? { period } : {}) },
    })
    return (
      res.data.data || {
        frequency,
        periodKey: '',
        items: [],
      }
    )
  },

  listStaff: async (): Promise<TargetAssigneeUser[]> => {
    const res = await api.get('/workspace/targets/staff')
    return res.data.data || []
  },

  createTarget: async (payload: CreateRecurringTargetPayload): Promise<RecurringTargetItem> => {
    const res = await api.post('/workspace/targets', payload)
    return res.data.data
  },

  updateTarget: async (
    targetId: string,
    payload: UpdateRecurringTargetPayload
  ): Promise<RecurringTargetItem> => {
    const res = await api.patch(`/workspace/targets/${targetId}`, payload)
    return res.data.data
  },

  addLog: async (targetId: string, payload: CreateTargetLogPayload): Promise<TargetLogItem> => {
    const res = await api.post(`/workspace/targets/${targetId}/logs`, payload)
    return res.data.data
  },

  deleteLog: async (targetId: string, logId: string): Promise<void> => {
    await api.delete(`/workspace/targets/${targetId}/logs/${logId}`)
  },

  archiveTarget: async (targetId: string): Promise<void> => {
    await api.delete(`/workspace/targets/${targetId}`)
  },
}  