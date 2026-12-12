import api from './axios'
import type { StaffAccount, StaffPresencePeriod } from '../types/auth'

export const staffPresenceService = {
  async recordHeartbeat() {
    await api.post('/auth/presence')
  },

  async getForDay(id: string, from: string, to: string) {
    const res = await api.get<{
      user: StaffAccount
      periods: StaffPresencePeriod[]
    }>(`/auth/users/${id}/presence`, { params: { from, to } })
    return res.data
  },
}
