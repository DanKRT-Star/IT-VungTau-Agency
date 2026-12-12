import type { ServiceCatalog } from '../../types/service'
import { Badge } from '../ui/Badge'

interface Props {
  service: ServiceCatalog
  canDelete: boolean
  onAddPackage: () => void
  onDelete: () => void
}

export function ServiceHeader({ service, canDelete, onAddPackage, onDelete }: Props) {
  return (
    <div className="surface flex flex-wrap items-center justify-between gap-3 p-5">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-lg font-semibold tracking-tight text-mist-100">{service.name}</h2>
          <Badge tone="neutral">Mã: {service.code}</Badge>
        </div>
        <p className="mt-1 text-sm text-mist-400">
          {service.description || 'Không có mô tả cho loại dịch vụ này.'}
        </p>
      </div>

      <div className="flex gap-2">
        <button type="button" onClick={onAddPackage} className="btn btn-soft">
          + Thêm gói dịch vụ
        </button>
        {canDelete && (
          <button type="button" onClick={onDelete} className="btn btn-danger">
            Xóa loại dịch vụ
          </button>
        )}
      </div>
    </div>
  )
}