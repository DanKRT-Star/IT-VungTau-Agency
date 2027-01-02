import type { ReactNode } from 'react'

interface TabOption<T extends string> {
  value: T
  label: ReactNode
}

interface Props<T extends string> {
  options: TabOption<T>[]
  value: T
  onChange: (value: T) => void
  ariaLabel?: string
  size?: 'default' | 'sm'
}

/** Tab chuyển đổi dạng "viên thuốc", chia đều chiều ngang. Dùng cho mọi trang có 2 tab. */
export function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'default',
}: Props<T>) {
  const count = options.length
  const activeIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value)
  )
  const isSmall = size === 'sm'

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`relative grid w-full border border-line bg-surface/80 ${
        isSmall ? 'gap-1 rounded-xl p-1' : 'gap-2 rounded-2xl p-1.5'
      }`}
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      {count > 0 && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute border border-success/40 bg-success/15 transition-transform duration-200 ease-out motion-reduce:transition-none ${
            isSmall ? 'top-1 bottom-1 left-1 rounded-lg' : 'top-1.5 bottom-1.5 left-1.5 rounded-xl'
          }`}
          style={{
            width: isSmall
              ? `calc((100% - 0.5rem - ${(count - 1) * 0.25}rem) / ${count})`
              : `calc((100% - 0.75rem - ${(count - 1) * 0.5}rem) / ${count})`,
            transform: isSmall
              ? `translateX(calc(${activeIndex} * (100% + 0.25rem)))`
              : `translateX(calc(${activeIndex} * (100% + 0.5rem)))`,
          }}
        />
      )}

      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.value)}
            className={`relative z-10 w-full font-semibold transition-colors duration-150 ${
              isSmall ? 'rounded-lg px-2.5 py-1.5 text-xs' : 'rounded-xl px-4 py-2.5 text-sm'
            } ${
              active
                ? 'text-success'
                : 'text-fg-soft hover:bg-hover/60 hover:text-fg'
            }`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}