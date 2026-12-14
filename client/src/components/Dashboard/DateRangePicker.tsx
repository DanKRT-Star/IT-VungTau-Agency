import { PRESETS, toDateInput, type CustomRange, type RangePreset } from './dateRange'

const inputCls =
  'w-full min-w-0 rounded-lg border border-ink-700 bg-ink-800 px-3 py-1.5 text-xs text-mist-100 [color-scheme:dark] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-warning sm:w-auto'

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
    <div className="flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:items-end">
      {/* Điện thoại: một hàng chip vuốt ngang; từ sm: xuống dòng như cũ */}
      <div
        role="group"
        aria-label="Khoảng thời gian"
        className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none sm:flex-wrap sm:justify-end sm:overflow-visible sm:pb-0 [&::-webkit-scrollbar]:hidden"
      >
        {PRESETS.map((p) => {
          const on = p.id === preset
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={on}
              onClick={() => onPresetChange(p.id)}
              className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-warning ${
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
        <div className="grid w-full grid-cols-2 gap-2 text-xs text-mist-300 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
          <label className="grid gap-1 sm:flex sm:items-center sm:gap-2">
            Từ ngày
            <input
              type="date"
              value={custom.from}
              max={custom.to || today}
              onChange={(e) => onCustomChange({ ...custom, from: e.target.value })}
              className={inputCls}
            />
          </label>
          <label className="grid gap-1 sm:flex sm:items-center sm:gap-2">
            Đến ngày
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
            <span role="alert" className="col-span-2 text-danger">
              Ngày bắt đầu phải trước ngày kết thúc.
            </span>
          )}
        </div>
      )}
    </div>
  )
}