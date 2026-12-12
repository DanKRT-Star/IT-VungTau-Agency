import { PRESETS, toDateInput, type CustomRange, type RangePreset } from './dateRange'

const inputCls =
  'rounded-lg border border-ink-700 bg-ink-800 px-3 py-1.5 text-xs text-mist-100 [color-scheme:dark] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-warning'

export function DateRangePicker({
  preset,
  custom,
  onPresetChange,
  onCustomChange,
}: {
  preset: RangePreset
  custom: CustomRange
  onPresetChange: (preset: RangePreset) => void
  onCustomChange: (range: CustomRange) => void
}) {
  const today = toDateInput(new Date())
  const reversed = custom.from !== '' && custom.to !== '' && custom.from > custom.to

  return (
    <div className="flex flex-col gap-2 sm:items-end">
      <div
        role="group"
        aria-label="Khoảng thời gian"
        className="flex flex-wrap gap-1.5 sm:justify-end"
      >
        {PRESETS.map((p) => {
          const on = p.id === preset
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={on}
              onClick={() => onPresetChange(p.id)}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-warning ${
                on
                  ? 'border-warning bg-warning text-white'
                  : 'border-ink-700 bg-ink-800 text-mist-300 hover:border-warning hover:text-mist-100'
              }`}
            >
              {p.label}
            </button>
          )
        })}
      </div>

      {preset === 'custom' && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-mist-300">
          <label className="flex items-center gap-2">
            Từ ngày
            <input
              type="date"
              value={custom.from}
              max={custom.to || today}
              onChange={(e) => onCustomChange({ ...custom, from: e.target.value })}
              className={inputCls}
            />
          </label>
          <label className="flex items-center gap-2">
            đến ngày
            <input
              type="date"
              value={custom.to}
              min={custom.from || undefined}
              max={today}
              onChange={(e) => onCustomChange({ ...custom, to: e.target.value })}
              className={inputCls}
            />
          </label>
          {reversed && (
            <span role="alert" className="text-danger">
              Ngày bắt đầu phải trước ngày kết thúc.
            </span>
          )}
        </div>
      )}
    </div>
  )
}
