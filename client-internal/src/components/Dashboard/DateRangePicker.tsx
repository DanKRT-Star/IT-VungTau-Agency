import { PRESETS, toDateInput, type CustomRange, type RangePreset } from './dateRange'

const defaultInputCls =
  'w-full min-w-0 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-warning sm:w-auto'

const heroInputCls =
  'w-full min-w-0 rounded-lg border border-white/25 bg-black/45 px-3 py-1.5 text-xs text-white [color-scheme:dark] backdrop-blur-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 sm:w-auto'

export function DateRangePicker({
  preset,
  custom,
  onPresetChange,
  onCustomChange,
  tone = 'default',
}: {
  preset: RangePreset
  custom: CustomRange
  onPresetChange: (preset: RangePreset) => void
  onCustomChange: (range: CustomRange) => void
  tone?: 'default' | 'hero'
}) {
  const today = toDateInput(new Date())
  const reversed = custom.from !== '' && custom.to !== '' && custom.from > custom.to
  const isHero = tone === 'hero'
  const inputCls = isHero ? heroInputCls : defaultInputCls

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
          const chipCls = isHero
            ? on
              ? 'border-amber-300 bg-amber-300 text-zinc-950 font-semibold'
              : 'border-white/25 bg-white/12 text-white/90 backdrop-blur-sm hover:border-amber-300/75 hover:bg-white/22 hover:text-white'
            : on
              ? 'border-warning bg-warning text-on-solid'
              : 'border-line bg-surface text-fg-soft hover:border-warning hover:text-fg'
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={on}
              onClick={() => onPresetChange(p.id)}
              className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-warning ${chipCls}`}
            >
              {p.label}
            </button>
          )
        })}
      </div>

      {preset === 'custom' && (
        <div
          className={`grid w-full grid-cols-2 gap-2 text-xs sm:flex sm:w-auto sm:flex-wrap sm:items-center ${
            isHero ? 'text-white/85' : 'text-fg-soft'
          }`}
        >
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
            <span role="alert" className={`col-span-2 ${isHero ? 'text-red-300' : 'text-danger'}`}>
              Ngày bắt đầu phải trước ngày kết thúc.
            </span>
          )}
        </div>
      )}
    </div>
  )
}