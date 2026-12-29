import { useEffect, useState } from 'react'
import { ticketService } from '../services/ticketService'

let cachedRequired: boolean | null = null

export function useTicketConfig() {
  const [requireServiceTicket, setRequireServiceTicket] = useState<boolean>(
    cachedRequired ?? false
  )
  const [loading, setLoading] = useState(cachedRequired === null)

  useEffect(() => {
    let active = true
    if (cachedRequired !== null) {
      return
    }
    ticketService
      .fetchTicketConfig()
      .then((cfg) => {
        cachedRequired = Boolean(cfg.requireServiceTicket)
        if (active) setRequireServiceTicket(cachedRequired)
      })
      .catch(() => {
        if (active) setRequireServiceTicket(false)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  return { requireServiceTicket, loading }
}
