import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import type { ServicePackage } from '../../types/service'
import { formatVND } from '../../utils/format'
import { Badge } from '../ui/Badge'
import { SelectionCheckbox } from '../ui/BulkActionBar'
import { RowActions, RowButton } from '../ui/DataTable'

interface Props {
  pkg: ServicePackage
  serviceId: string
  vendorName: string
  /** Thứ tự thẻ, dùng cho hiệu ứng hiện so le (cần nằm trong <Reveal>) */
  index: number
  canEdit: boolean
  canDelete: boolean
  selectionEnabled?: boolean
  selected?: boolean
  selectDisabledReason?: string | null
  onToggleSelect?: () => void
  onEdit: () => void
  onRemove: () => void
}

export function ServicePackageCard({
  pkg,
  serviceId,
  vendorName,
  index,
  canEdit,
  canDelete,
  selectionEnabled = false,
  selected = false,
  selectDisabledReason = null,
  onToggleSelect,
  onEdit,
  onRemove,
}: Props) {
  const finalPrice = pkg.sellingPrice * (1 + pkg.vatRate / 100)

  return (
    <div
      style={{ '--i': Math.min(index, 10) } as CSSProperties}
      className={`row-in surface flex flex-col justify-between gap-4 p-4 transition-colors duration-200 hover:border-warning ${
        selected ? 'border-rev bg-rev/5' : ''
      }`}
    >
      <div>
        <div className="mb-3 flex items-center justify-between gap-2 border-b border-ink-700 pb-3">
          <div className="flex min-w-0 items-center gap-2">
            {selectionEnabled && pkg._id && (
              <SelectionCheckbox
                checked={selected}
                disabled={Boolean(selectDisabledReason)}
                title={selectDisabledReason || undefined}
                onChange={onToggleSelect}
                aria-label={`Chọn gói ${pkg.packageName}`}
              />
            )}
            <Badge tone="brand">{vendorName}</Badge>
          </div>
          <span className="shrink-0 text-xs text-mist-400">
            {pkg.unitPeriod === 'YEAR' ? 'Theo năm' : 'Theo tháng'}
          </span>
        </div>

        {pkg._id ? (
          <Link
            to={`/services/${serviceId}/packages/${pkg._id}`}
            className="text-base font-bold hover:underline"
          >
            {pkg.packageName}
          </Link>
        ) : (
          <h4 className="text-base font-bold">{pkg.packageName}</h4>
        )}

        <div className="mt-3 space-y-1.5 rounded-xl border border-ink-700 bg-ink-900/60 p-3 text-sm">
          <div className="flex justify-between text-mist-300">
            <span>Giá vốn nhập</span>
            <span className="font-medium text-mist-100 tabular-nums">
              {formatVND(pkg.costPrice)}
            </span>
          </div>
          <div className="flex justify-between text-mist-300">
            <span>Giá bán ra</span>
            <span className="font-medium text-mist-100 tabular-nums">
              {formatVND(pkg.sellingPrice)}
            </span>
          </div>
          <div className="flex items-center justify-between border-t border-ink-700/80 pt-1.5 font-semibold text-mist-100">
            <span>Giá sau VAT ({pkg.vatRate}%)</span>
            <span className="text-rev tabular-nums">{formatVND(finalPrice)}</span>
          </div>
        </div>
      </div>

      {pkg._id && (canEdit || canDelete) && (
        <div className="border-t border-ink-700 pt-3">
          <RowActions>
            {canEdit && (
              <RowButton kind="edit" onClick={onEdit}>
                Chỉnh sửa
              </RowButton>
            )}
            {canDelete && (
              <RowButton kind="danger" onClick={onRemove}>
                Xóa gói
              </RowButton>
            )}
          </RowActions>
        </div>
      )}
    </div>
  )
}