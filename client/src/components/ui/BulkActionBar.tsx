import { useEffect, useRef, type InputHTMLAttributes } from 'react'

interface SelectionCheckboxProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  indeterminate?: boolean
}

export function SelectionCheckbox({
  indeterminate = false,
  className = '',
  ...props
}: SelectionCheckboxProps) {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.indeterminate = indeterminate
    }
  }, [indeterminate])

  return (
    <input
      ref={inputRef}
      type="checkbox"
      className={`size-4 rounded border-ink-600 accent-rev cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${className}`}
      {...props}
    />
  )
}

interface BulkActionBarProps {
  selectedCount: number
  totalSelectable: number
  allSelected: boolean
  someSelected?: boolean
  loading?: boolean
  itemLabel: string
  actionLabel?: string
  /** Hiện thanh chọn tất cả ngay cả khi chưa chọn mục nào (dùng cho dạng lưới card hoặc mobile) */
  alwaysShowSelectAll?: boolean
  mobileOnlySelectAll?: boolean
  onToggleAll: () => void
  onClear: () => void
  onDeleteSelected: () => void
}

export function BulkActionBar({
  selectedCount,
  totalSelectable,
  allSelected,
  someSelected = false,
  loading = false,
  itemLabel,
  actionLabel = 'Xóa đã chọn',
  alwaysShowSelectAll = false,
  mobileOnlySelectAll = false,
  onToggleAll,
  onClear,
  onDeleteSelected,
}: BulkActionBarProps) {
  if (totalSelectable === 0 && selectedCount === 0) return null

  if (selectedCount === 0) {
    if (!alwaysShowSelectAll && !mobileOnlySelectAll) return null
    return (
      <div
        className={`surface flex items-center justify-between gap-3 px-4 py-2.5 text-sm ${
          mobileOnlySelectAll && !alwaysShowSelectAll ? 'md:hidden' : ''
        }`}
      >
        <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-mist-300">
          <SelectionCheckbox
            checked={allSelected}
            indeterminate={someSelected}
            disabled={loading || totalSelectable === 0}
            onChange={onToggleAll}
            aria-label={`Chọn tất cả ${itemLabel} trên trang này`}
          />
          <span>
            Chọn tất cả trên trang này ({totalSelectable} {itemLabel})
          </span>
        </label>
      </div>
    )
  }

  return (
    <div
      role="region"
      aria-label={`Thao tác hàng loạt cho ${itemLabel}`}
      className="surface flex flex-wrap items-center justify-between gap-3 border-danger/35 bg-danger/5 px-4 py-2.5"
    >
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex cursor-pointer items-center gap-2 font-medium text-mist-100">
          <SelectionCheckbox
            checked={allSelected}
            indeterminate={someSelected}
            disabled={loading || totalSelectable === 0}
            onChange={onToggleAll}
            aria-label={`Chọn tất cả ${itemLabel} trên trang này`}
          />
          <span className="tabular-nums">
            Đã chọn <strong className="text-mist-100">{selectedCount}</strong> {itemLabel}
          </span>
        </label>
        <button
          type="button"
          onClick={onClear}
          disabled={loading}
          className="text-xs font-medium text-mist-400 transition-colors hover:text-mist-100"
        >
          Bỏ chọn
        </button>
      </div>

      <button
        type="button"
        disabled={loading}
        onClick={onDeleteSelected}
        className="btn btn-danger text-xs tabular-nums"
      >
        {loading ? 'Đang xử lý...' : `${actionLabel} (${selectedCount})`}
      </button>
    </div>
  )
}
