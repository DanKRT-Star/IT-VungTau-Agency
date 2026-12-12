import { KPI_PRESETS, type KpiPreset } from '../../utils/staffKpi'

interface Props {
  preset: KpiPreset
  onPresetChange: (preset: KpiPreset) => void
  customFrom: string
  customTo: string
  onCustomFromChange: (value: string) => void
  onCustomToChange: (value: string) => void
}

// Chọn kỳ xem KPI: có sẵn (tháng này, tháng trước, 30 ngày) hoặc tùy chọn khoảng ngày
export function KpiPeriodControls({
  preset,
  onPresetChange,
  customFrom,
  customTo,
  onCustomFromChange,
  onCustomToChange,
}: Props) {
  return (
    <>
      <label className="grid gap-1.5 text-xs font-medium text-mist-300">
        Kỳ xem
        <select
          value={preset}
          onChange={(e) => onPresetChange(e.target.value as KpiPreset)}
          className="field h-10 min-w-44"
        >
          {KPI_PRESETS.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      {preset === 'custom' && (
        <>
          <label className="grid gap-1.5 text-xs font-medium text-mist-300">
            Từ ngày
            <input
              type="date"
              value={customFrom}
              onChange={(e) => onCustomFromChange(e.target.value)}
              className="field h-10"
            />
          </label>
          <label className="grid gap-1.5 text-xs font-medium text-mist-300">
            Đến ngày
            <input
              type="date"
              value={customTo}
              onChange={(e) => onCustomToChange(e.target.value)}
              className="field h-10"
            />
          </label>
        </>
      )}
    </>
  )
}