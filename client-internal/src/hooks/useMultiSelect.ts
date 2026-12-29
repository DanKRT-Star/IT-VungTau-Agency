import { useCallback, useMemo, useState } from 'react'

export function useMultiSelect(selectableIds: string[]) {
  const [rawSelectedIds, setRawSelectedIds] = useState<string[]>([])

  const selectableSet = useMemo(() => new Set(selectableIds), [selectableIds])

  const selectedIds = useMemo(
    () => rawSelectedIds.filter((id) => selectableSet.has(id)),
    [rawSelectedIds, selectableSet]
  )

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])

  const allSelected =
    selectableIds.length > 0 && selectableIds.every((id) => selectedSet.has(id))
  const someSelected = selectedIds.length > 0 && !allSelected

  const isSelected = useCallback((id: string) => selectedSet.has(id), [selectedSet])

  const toggleOne = useCallback((id: string) => {
    setRawSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }, [])

  const toggleAll = useCallback(() => {
    if (selectableIds.length === 0) return
    setRawSelectedIds((prev) => {
      const currentVisible = prev.filter((id) => selectableSet.has(id))
      if (currentVisible.length === selectableIds.length) {
        return []
      }
      return [...selectableIds]
    })
  }, [selectableIds, selectableSet])

  const clearSelection = useCallback(() => {
    setRawSelectedIds([])
  }, [])

  return {
    selectedIds,
    selectedCount: selectedIds.length,
    allSelected,
    someSelected,
    isSelected,
    toggleOne,
    toggleAll,
    clearSelection,
  }
}
