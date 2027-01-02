import api from './axios'
import type { MyOverview, StatsOverview, StatsQuery } from '../types/stats'

export const statsService = {
  fetchOverview: async (params: StatsQuery = {}): Promise<StatsOverview> => {
    const res = await api.get('/stats/overview', { params })
    return res.data.data
  },

  fetchMyOverview: async (params: { from?: string; to?: string } = {}): Promise<MyOverview> => {
    const res = await api.get('/stats/my-overview', { params })
    return res.data.data
  },
}
