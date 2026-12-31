import { create } from 'zustand'
import { statsService } from '../services/statsService'
import { getApiErrorMessage } from '../utils/apiError'
import type { StatsState } from '../types/store'
import type { StatsQuery } from '../types/stats'

let latestRequestId = 0

// Khóa nhận diện một yêu cầu: đổi khoảng ngày HOẶC cách nhóm đều là yêu cầu mới
export const getRangeKey = (params: StatsQuery) =>
  `${params.from ?? ''}|${params.to ?? ''}|${params.groupBy ?? ''}`

export const useStatsStore = create<StatsState>()((set) => ({
  overview: null,
  overviewKey: null,
  loadingKey: null,
  error: null,
  errorKey: null,

  reset: () => {
    latestRequestId += 1
    set({
      overview: null,
      overviewKey: null,
      loadingKey: null,
      error: null,
      errorKey: null,
    })
  },

  fetchOverview: async (params) => {
    const requestId = ++latestRequestId
    const key = getRangeKey(params)
    set({ loadingKey: key, error: null, errorKey: null })

    try {
      const overview = await statsService.fetchOverview(params)
      if (requestId === latestRequestId) {
        set({ overview, overviewKey: key, loadingKey: null, error: null, errorKey: null })
      }
    } catch (error) {
      console.error('Lỗi xảy ra khi fetchOverview:', error)
      if (requestId === latestRequestId) {
        set({
          loadingKey: null,
          error: getApiErrorMessage(error, 'Không tải được số liệu thống kê'),
          errorKey: key,
        })
      }
    }
  },
}))
