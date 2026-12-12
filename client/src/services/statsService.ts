import api from './axios'
import type { StatsOverview, StatsQuery } from '../types/stats'

export const statsService = {
  fetchOverview: async (params: StatsQuery = {}): Promise<StatsOverview> => {
    const res = await api.get('/stats/overview', { params })
    return res.data.data
  },
}
