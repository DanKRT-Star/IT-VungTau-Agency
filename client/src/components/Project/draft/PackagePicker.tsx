import { useMemo, useState } from 'react'
import { formatVND } from '../../../utils/format'
import { periodLabel, todayInput, type Period } from '../../../utils/projectDraft'
import type { ServiceCatalog, ServicePackage } from '../../../types/service'

interface Props {
  services: ServiceCatalog[]
  vendorNameOf: (vendorId: ServicePackage['vendorId']) => string
  isAdded: (serviceId: string, pkg: ServicePackage) => boolean
  onAdd: (
    service: ServiceCatalog,
    pkg: ServicePackage,
    options: { duration: number; startDate: string }
  ) => void
}

// Chọn gói dịch vụ bổ sung: tab loại dịch vụ + bộ lọc chu kỳ / thời lượng / ngày bắt đầu + lưới gói
export function PackagePicker({ services, vendorNameOf, isAdded, onAdd }: Props) {
  const [serviceId, setServiceId] = useState('')
  const [period, setPeriod] = useState<Period>('YEAR')
  const [duration, setDuration] = useState(1)
  const [startDate, setStartDate] = useState(todayInput)
  const [keyword, setKeyword] = useState('')

  const service = services.find((s) => s._id === serviceId)

  const packages = useMemo(() => {
    if (!service) return []
    const kw = keyword.trim().toLowerCase()
    return service.packages.filter((pkg) => {
      if (pkg.unitPeriod !== period) return false
      if (!kw) return true
      return (
        vendorNameOf(pkg.vendorId).toLowerCase().includes(kw) ||
        pkg.packageName.toLowerCase().includes(kw)
      )
    })
  }, [service, period, keyword, vendorNameOf])

  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="Loại dịch vụ" className="flex gap-2 overflow-x-auto border-b border-ink-700">
        {services.length === 0 && (
          <p className="py-2 text-xs text-mist-400">Chưa có dịch vụ nào trong danh mục.</p>
        )}
        {services.map((s) => (
          <button
            key={s._id}
            type="button"
            role="tab"
            aria-selected={serviceId === s._id}
            onClick={() => {
              setServiceId(s._id)
              setKeyword('')
            }}
            className={`shrink-0 border-b-2 px-3 py-2 text-sm transition-colors ${
              serviceId === s._id
                ? 'border-rev font-semibold text-rev'
                : 'border-transparent text-mist-300 hover:text-mist-100'
            }`}
          >
            {s.name}
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <span className="label">Thuê theo</span>
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-ink-700 bg-ink-900/60 p-1">
            {(['MONTH', 'YEAR'] as const).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={period === p}
                onClick={() => setPeriod(p)}
                className={`rounded px-2 py-1 text-sm ${
                  period === p
                    ? 'bg-rev font-medium text-primary-foreground'
                    : 'text-mist-300 hover:bg-ink-700'
                }`}
              >
                {p === 'MONTH' ? 'Tháng' : 'Năm'}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="label">Thời lượng ({periodLabel(period)})</label>
          <input
            type="number"
            min={1}
            value={duration}
            onChange={(e) => setDuration(Math.max(1, Math.floor(Number(e.target.value)) || 1))}
            className="field"
          />
        </div>
        <div>
          <label className="label">Ngày bắt đầu</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="field"
          />
        </div>
      </div>

      <input
        type="search"
        value={keyword}
        onChange={(e) => setKeyword(e.target.value)}
        placeholder="Tìm theo nhà cung cấp hoặc tên gói..."
        aria-label="Tìm gói dịch vụ"
        className="field"
      />

      {!service ? (
        <p className="py-6 text-center text-xs text-mist-400">Chọn một loại dịch vụ để xem các gói.</p>
      ) : packages.length === 0 ? (
        <p className="py-6 text-center text-xs text-mist-400">
          Không có gói theo {periodLabel(period)} phù hợp.
        </p>
      ) : (
        <div className="grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
          {packages.map((pkg, index) => {
            const added = isAdded(service._id, pkg)
            return (
              <button
                key={pkg._id || index}
                type="button"
                disabled={added}
                onClick={() => onAdd(service, pkg, { duration, startDate })}
                className={`space-y-1.5 rounded-lg border bg-ink-900/60 p-3 text-left text-xs transition ${
                  added
                    ? 'cursor-not-allowed border-profit/40 bg-profit/10'
                    : 'border-ink-700 hover:border-warning/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-rev">{vendorNameOf(pkg.vendorId)}</span>
                  <span className={added ? 'text-profit' : 'text-rev'}>
                    {added ? 'Đã thêm' : 'Thêm gói'}
                  </span>
                </div>
                <div className="truncate text-sm font-bold text-mist-100">{pkg.packageName}</div>
                <div className="flex justify-between text-mist-400">
                  <span>Giá bán / {periodLabel(pkg.unitPeriod)}</span>
                  <span className="font-semibold text-mist-100 tabular-nums">
                    {formatVND(pkg.sellingPrice)}
                  </span>
                </div>
                <div className="flex justify-between text-mist-400">
                  <span>VAT {pkg.vatRate}%</span>
                  <span className="tabular-nums">Vốn {formatVND(pkg.costPrice)}</span>
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
