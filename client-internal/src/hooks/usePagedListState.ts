import { useCallback, useEffect, useState } from 'react'

export function usePagedListState(delayMs = 300, initialQuery = '') {
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState(initialQuery)
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery.trim())

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed === debouncedQuery) return
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed)
      setPage(1)
    }, delayMs)
    return () => window.clearTimeout(timer)
  }, [query, debouncedQuery, delayMs])

  const submitSearch = useCallback(() => {
    const trimmed = query.trim()
    if (trimmed !== debouncedQuery) {
      setDebouncedQuery(trimmed)
      setPage(1)
    }
  }, [query, debouncedQuery])

  return { page, setPage, query, setQuery, debouncedQuery, submitSearch }
}
