import type { ServiceCatalog, ServicePackage } from '../../types/service'
import { formatVND } from '../../utils/format'
import { Badge } from '../ui/Badge'

interface Props {
  service: ServiceCatalog
  pkg: ServicePackage
  vendorName: string
  canEdit?: boolean
  onEdit: () => void
}

export function ServicePackageCatalogCard({
  service,
  pkg,
  vendorName,
  canEdit = false,
  onEdit,
}: Props) {
  const unitText = pkg.unitPeriod === 'YEAR' ? 'năm' : 'tháng'
  const catalogMargin =
    pkg.sellingPrice > 0 ? ((pkg.sellingPrice - pkg.costPrice) / pkg.sellingPrice) * 100 : 0

  return (
    <div className="card-hover-frame rounded-2xl border border-line bg-surface/80 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-fg">
            {pkg.packageName}
          </h1>
          <Badge tone="brand">{vendorName}</Badge>
          <Badge tone="neutral">Theo {unitText}</Badge>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="rounded-xl bg-warning px-3.5 py-1.5 text-xs font-medium text-on-solid transition-colors hover:bg-warning-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-warning"
          >
            Chỉnh sửa gói
          </button>
        )}
      </div>

      <p className="mt-1.5 text-xs text-fg-muted">
        Loại dịch vụ: <span className="font-semibold text-fg">{service.name}</span>
        <span className="ml-2 rounded border border-line-strong bg-subtle/80 px-1.5 py-0.5 font-mono text-[11px] text-fg-soft">
          {service.code}
        </span>
      </p>

      <div className="mt-5 grid grid-cols-2 gap-4 rounded-xl border border-line bg-subtle/60 p-4 text-xs sm:grid-cols-4">
        <div>
          <span className="block text-fg-muted">Giá vốn / {unitText}</span>
          <strong className="mt-1 block text-sm font-semibold text-fg tabular-nums">
            {formatVND(pkg.costPrice)}
          </strong>
        </div>
        <div>
          <span className="block text-fg-muted">Giá bán / {unitText}</span>
          <strong className="mt-1 block text-sm font-semibold text-success tabular-nums">
            {formatVND(pkg.sellingPrice)}
          </strong>
        </div>
        <div>
          <span className="block text-fg-muted">VAT</span>
          <strong className="mt-1 block text-sm font-semibold text-fg tabular-nums">
            {pkg.vatRate}%
          </strong>
        </div>
        <div>
          <span className="block text-fg-muted">Biên lợi nhuận (giá hiện tại)</span>
          <strong
            className={`mt-1 block text-sm font-semibold tabular-nums ${
              catalogMargin >= 0 ? 'text-success' : 'text-danger'
            }`}
          >
            {catalogMargin.toFixed(1)}%
          </strong>
        </div>
      </div>
    </div>
  )
}