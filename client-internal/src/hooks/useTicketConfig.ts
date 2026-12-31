import { useEffect } from 'react'
import { create } from 'zustand'
import { ticketService } from '../services/ticketService'

interface TicketConfigState {
  requireServiceTicket: boolean
  loaded: boolean
  loading: boolean
  error: boolean
  fetchConfig: () => Promise<void>
  reset: () => void
}

let configEpoch = 0
let inFlightConfig: Promise<void> | null = null

export const useTicketConfigStore = create<TicketConfigState>()((set, get) => ({
  requireServiceTicket: false,
  loaded: false,
  loading: false,
  error: false,

  reset: () => {
    configEpoch += 1
    inFlightConfig = null
    set({
      requireServiceTicket: false,
      loaded: false,
      loading: false,
      error: false,
    })
  },

  fetchConfig: () => {
    if (get().loaded) return Promise.resolve()
    if (inFlightConfig) return inFlightConfig

    const epoch = configEpoch
    set({ loading: true, error: false })
    inFlightConfig = ticketService
      .fetchTicketConfig()
      .then((cfg) => {
        if (epoch !== configEpoch) return
        set({
          requireServiceTicket: Boolean(cfg.requireServiceTicket),
          loaded: true,
          loading: false,
          error: false,
        })
      })
      .catch(() => {
        if (epoch !== configEpoch) return
        // Không lưu cache false khi lỗi mạng để lần mở sau tự thử lại
        set({
          requireServiceTicket: false,
          loaded: false,
          loading: false,
          error: true,
        })
      })
      .finally(() => {
        if (epoch === configEpoch) {
          inFlightConfig = null
        }
      })

    return inFlightConfig
  },
}))

export function useTicketConfig() {
  const requireServiceTicket = useTicketConfigStore((s) => s.requireServiceTicket)
  const loaded = useTicketConfigStore((s) => s.loaded)
  const loading = useTicketConfigStore((s) => s.loading)
  const error = useTicketConfigStore((s) => s.error)
  const fetchConfig = useTicketConfigStore((s) => s.fetchConfig)

  useEffect(() => {
    if (!loaded && !loading) {
      void fetchConfig()
    }
  }, [loaded, loading, fetchConfig])

  return { requireServiceTicket, loading: !loaded && loading, error, retry: fetchConfig }
}
