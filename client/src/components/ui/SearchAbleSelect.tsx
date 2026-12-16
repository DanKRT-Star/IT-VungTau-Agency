import { useState, useRef, useEffect, useMemo } from 'react'

export interface SelectOption {
  value: string
  label: string
  subLabel?: string
  /** Chuỗi phụ dùng để tìm kiếm thêm (VD: SĐT, mã, email) nếu không nằm trong label */
  keywords?: string
}

interface SearchableSelectProps {
  options: SelectOption[]
  value: string
  onChange: (value: string) => void
  placeholder?: string
  emptyOptionLabel?: string
  noResultsText?: string
  ariaLabel?: string
  disabled?: boolean
}

const normalizeText = (str: string) =>
  str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

const formatDisplay = (opt: SelectOption | null) =>
  opt ? (opt.subLabel ? `${opt.label} (${opt.subLabel})` : opt.label) : ''

export function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = 'Tìm kiếm...',
  emptyOptionLabel = '-- Không chọn --',
  noResultsText = 'Không tìm thấy kết quả phù hợp',
  ariaLabel,
  disabled = false,
}: SearchableSelectProps) {
  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  )

  const [searchText, setSearchText] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(0)

  const containerRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const isKeyboardNavRef = useRef(false)

  const inputValue = isOpen ? searchText : formatDisplay(selectedOption)

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false)
        setSearchText('')
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const filteredOptions = useMemo(() => {
    const keyword = normalizeText(searchText)
    if (!isOpen || !keyword || searchText === formatDisplay(selectedOption)) {
      return options
    }

    return options.filter((opt) => {
      const searchable = `${opt.label} ${opt.subLabel ?? ''} ${opt.keywords ?? ''}`
      return normalizeText(searchable).includes(keyword)
    })
  }, [options, searchText, isOpen, selectedOption])

  const activeIndex =
    filteredOptions.length > 0
      ? Math.min(highlightedIndex, filteredOptions.length - 1)
      : 0

  useEffect(() => {
    if (!isOpen || !listRef.current || !isKeyboardNavRef.current) return
    isKeyboardNavRef.current = false
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-option-index="${activeIndex}"]`
    )
    activeEl?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, isOpen])

  const openDropdown = () => {
    setSearchText(formatDisplay(selectedOption))
    setHighlightedIndex(0)
    setIsOpen(true)
  }

  const handleSelect = (opt: SelectOption | null) => {
    onChange(opt ? opt.value : '')
    setSearchText('')
    setHighlightedIndex(0)
    setIsOpen(false)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        openDropdown()
      }
      return
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        isKeyboardNavRef.current = true
        setHighlightedIndex((prev) =>
          filteredOptions.length > 0 ? (prev + 1) % filteredOptions.length : 0
        )
        break
      case 'ArrowUp':
        e.preventDefault()
        isKeyboardNavRef.current = true
        setHighlightedIndex((prev) =>
          filteredOptions.length > 0
            ? (prev - 1 + filteredOptions.length) % filteredOptions.length
            : 0
        )
        break
      case 'Enter':
        e.preventDefault()
        if (filteredOptions[activeIndex]) {
          handleSelect(filteredOptions[activeIndex])
        }
        break
      case 'Escape':
        setIsOpen(false)
        setSearchText('')
        break
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <input
          type="text"
          disabled={disabled}
          aria-label={ariaLabel}
          aria-expanded={isOpen}
          aria-autocomplete="list"
          placeholder={placeholder}
          value={inputValue}
          onFocus={openDropdown}
          onKeyDown={handleKeyDown}
          onChange={(e) => {
            const nextVal = e.target.value
            setSearchText(nextVal)
            setHighlightedIndex(0)
            if (!isOpen) setIsOpen(true)
            if (value) onChange('')
          }}
          className={`field pr-12 ${isOpen ? 'border-info ring-2 ring-info/25' : ''}`}
        />

        <div className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
          {inputValue && !disabled && (
            <button
              type="button"
              tabIndex={-1}
              onClick={() => handleSelect(null)}
              aria-label="Xóa lựa chọn"
              className="rounded px-1 text-xs text-mist-400 transition-colors hover:bg-ink-700 hover:text-mist-100"
            >
              ✕
            </button>
          )}
          <span
            aria-hidden="true"
            className={`pointer-events-none text-[10px] text-mist-400 transition-transform duration-150 ${
              isOpen ? 'rotate-180 text-info' : ''
            }`}
          >
            ▼
          </span>
        </div>
      </div>

      {isOpen && !disabled && (
        <ul
          ref={listRef}
          role="listbox"
          className="scroll-dark absolute z-40 mt-1.5 max-h-56 w-full overflow-y-auto rounded-xl border border-ink-600 bg-ink-800 p-1 text-sm shadow-2xl ring-1 ring-ink-700"
        >
          <li
            role="option"
            aria-selected={!value}
            onClick={() => handleSelect(null)}
            className="cursor-pointer rounded-lg px-3 py-2 text-xs text-mist-400 transition-colors hover:bg-ink-900 hover:text-mist-100"
          >
            {emptyOptionLabel}
          </li>

          <div className="my-1 border-t border-ink-700" />

          {filteredOptions.length > 0 ? (
            filteredOptions.map((opt, idx) => {
              const isSelected = opt.value === value
              const isHighlighted = idx === activeIndex
              return (
                <li
                  key={opt.value}
                  data-option-index={idx}
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onClick={() => handleSelect(opt)}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 transition-colors ${
                    isSelected
                      ? 'bg-info/15 font-semibold text-info'
                      : isHighlighted
                        ? 'bg-ink-900 text-rev'
                        : 'text-mist-100'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate">{opt.label}</div>
                    {opt.subLabel && (
                      <div
                        className={`truncate text-xs ${
                          isSelected ? 'text-info/80' : 'text-mist-400'
                        }`}
                      >
                        {opt.subLabel}
                      </div>
                    )}
                  </div>

                  {isSelected && (
                    <span aria-hidden="true" className="shrink-0 text-xs font-bold text-info">
                      ✓
                    </span>
                  )}
                </li>
              )
            })
          ) : (
            <li className="px-3 py-3 text-center text-xs text-mist-400">
              {noResultsText}
            </li>
          )}
        </ul>
      )}
    </div>
  )
}