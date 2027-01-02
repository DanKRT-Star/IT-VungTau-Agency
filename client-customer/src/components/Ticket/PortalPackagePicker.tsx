import { useMemo, useState } from 'react'
import type { DurationUnit, PortalCatalogPackage, PortalCatalogService } from '../../types/portal'
import { formatVND, unitLabel } from '../../utils/format'

type PeriodFilter = 'ALL' | DurationUnit

interface Props {
  services: PortalCatalogService[]
  loading?: boolean
  isAdded: (pkgId: string) => boolean
  onAdd: (service: PortalCatalogService, pkg: PortalCatalogPackage, duration: number) => void
}

// Chọn gói dịch vụ cho khách hàng (đồng bộ thiết kế lưới thẻ & bộ lọc của PackagePicker nội bộ;
// tuyệt đối không hiển thị giá vốn hay nhà cung cấp).
export function PortalPackagePicker({ services, loading = false, isAdded, onAdd }: Props) {
  const [serviceId, setServiceId] = useState<string>('ALL')
  const [period, setPeriod] = useState<PeriodFilter>('ALL')
  const [duration, setDuration] = useState(1)
  const [keyword, setKeyword] = useState('')

  const packages = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    const targetServices =
      serviceId === 'ALL' ? services : services.filter((svc) => svc._id === serviceId)

    return targetServices.flatMap((service) =>
      service.packages
        .filter((pkg) => {
          if (period !== 'ALL' && pkg.unitPeriod !== period) return false
          if (!kw) return true
          return (
            service.name.toLowerCase().includes(kw) ||
            service.code.toLowerCase().includes(kw) ||
            pkg.packageName.toLowerCase().includes(kw)
          )
        })
        .map((pkg) => ({ service, pkg }))
    )
  }, [services, serviceId, period, keyword])

  const tabIds = useMemo(() => ['ALL', ...services.map((s) => s._id)], [services])

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    const idx = tabIds.indexOf(serviceId)
    if (idx < 0 || tabIds.length <= 1) return
    e.preventDefault()
    const nextIdx =
      e.key === 'ArrowRight'
        ? (idx + 1) % tabIds.length
        : (idx - 1 + tabIds.length) % tabIds.length
    setServiceId(tabIds[nextIdx])
    const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')
    buttons[nextIdx]?.focus()
  }

  return (
    <div className="space-y-3">
      <div
        role="tablist"
        aria-label="Loại dịch vụ"
        onKeyDown={handleTabKeyDown}
        className="flex gap-2 overflow-x-auto border-b border-line"
      >
        {loading ? (
          <p className="py-2 text-xs text-fg-muted">Đang tải danh mục dịch vụ...</p>
        ) : services.length === 0 ? (
          <p className="py-2 text-xs text-fg-muted">Chưa có dịch vụ nào trong danh mục.</p>
        ) : (
          <>
            <button
              type="button"
              role="tab"
              aria-selected={serviceId === 'ALL'}
              onClick={() => setServiceId('ALL')}
              className={`shrink-0 border-b-2 px-3 py-2 text-sm transition-colors ${
                serviceId === 'ALL'
                  ? 'border-success font-semibold text-success'
                  : 'border-transparent text-fg-soft hover:text-fg'
              }`}
            >
              Tất cả
            </button>
            {services.map((svc) => (
              <button
                key={svc._id}
                type="button"
                role="tab"
                aria-selected={serviceId === svc._id}
                onClick={() => setServiceId(svc._id)}
                className={`shrink-0 border-b-2 px-3 py-2 text-sm transition-colors ${
                  serviceId === svc._id
                    ? 'border-success font-semibold text-success'
                    : 'border-transparent text-fg-soft hover:text-fg'
                }`}
              >
                {svc.name}
              </button>
            ))}
          </>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <div>
          <span className="label">Chu kỳ thuê</span>
          <div className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-subtle/60 p-1">
            {(
              [
                { value: 'ALL', label: 'Tất cả' },
                { value: 'MONTH', label: 'Tháng' },
                { value: 'YEAR', label: 'Năm' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={period === opt.value}
                onClick={() => setPeriod(opt.value)}
                className={`rounded px-2 py-1 text-sm transition-colors ${
                  period === opt.value
                    ? 'bg-success font-medium text-on-solid'
                    : 'text-fg-soft hover:bg-hover'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label htmlFor="portal-picker-duration" className="label">
            Thời lượng mặc định
          </label>
          <input
            id="portal-picker-duration"
            type="number"
            min={1}
            max={120}
            value={duration}
            onChange={(e) =>
              setDuration(Math.min(120, Math.max(1, Math.floor(Number(e.target.value)) || 1)))
            }
            className="field tabular-nums"
          />
        </div>
      </div>

      <input
        type="search"
        value={keyword}
        onChange={(e) => setKeyword(e.target.value)}
        placeholder="Tìm theo tên dịch vụ hoặc tên gói..."
        aria-label="Tìm gói dịch vụ"
        className="field"
      />

      {loading ? (
        <p className="py-6 text-center text-xs text-fg-muted">Đang tải danh sách gói...</p>
      ) : packages.length === 0 ? (
        <p className="py-6 text-center text-xs text-fg-muted">
          Không tìm thấy gói dịch vụ phù hợp.
        </p>
      ) : (
        <div className="grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
          {packages.map(({ service, pkg }) => {
            const added = isAdded(pkg._id)
            const grossUnit = Math.round(pkg.sellingPrice * (1 + pkg.vatRate / 100))
            return (
              <button
                key={pkg._id}
                type="button"
                disabled={added}
                onClick={() => onAdd(service, pkg, duration)}
                className={`space-y-1.5 rounded-lg border bg-subtle/60 p-3 text-left text-xs transition ${
                  added
                    ? 'cursor-not-allowed border-success/40 bg-success/10'
                    : 'border-line hover:border-warning/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-success">{service.name}</span>
                  <span className="shrink-0 font-medium text-success">
                    {added ? 'Đã thêm' : 'Thêm gói'}
                  </span>
                </div>
                <div className="truncate text-sm font-bold text-fg">{pkg.packageName}</div>
                <div className="flex justify-between gap-2 text-fg-muted">
                  <span>Giá / {unitLabel(pkg.unitPeriod)}</span>
                  <span className="font-semibold text-fg tabular-nums">
                    {formatVND(pkg.sellingPrice)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 text-fg-muted">
                  <span>VAT {pkg.vatRate}%</span>
                  <span className="tabular-nums">Gồm VAT: {formatVND(grossUnit)}</span>
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
