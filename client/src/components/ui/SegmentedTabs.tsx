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
}

/** Tab chuyển đổi dạng "viên thuốc", chia đều chiều ngang. Dùng cho mọi trang có 2 tab. */
export function SegmentedTabs<T extends string>({ options, value, onChange, ariaLabel }: Props<T>) {
  const count = options.length
  const activeIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value)
  )

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="relative grid w-full gap-2 rounded-2xl border border-ink-700 bg-ink-800/80 p-1.5"
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      {count > 0 && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1.5 bottom-1.5 left-1.5 rounded-xl border border-rev/40 bg-rev/15 transition-transform duration-200 ease-out motion-reduce:transition-none"
          style={{
            width: `calc((100% - 0.75rem - ${(count - 1) * 0.5}rem) / ${count})`,
            transform: `translateX(calc(${activeIndex} * (100% + 0.5rem)))`,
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
            className={`relative z-10 w-full rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors duration-150 ${
              active
                ? 'text-rev'
                : 'text-mist-300 hover:bg-ink-700/60 hover:text-mist-100'
            }`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}