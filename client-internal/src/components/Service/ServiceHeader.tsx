import { Plus as IconPlus, Trash2 as IconTrash2 } from 'lucide-react'
import type { ServiceCatalog } from '../../types/service'
import { Badge } from '../ui/Badge'

interface Props {
  service: ServiceCatalog
  canAdd?: boolean
  canDelete: boolean
  onAddPackage: () => void
  onDelete: () => void
}

export function ServiceHeader({
  service,
  canAdd = false,
  canDelete,
  onAddPackage,
  onDelete,
}: Props) {
  return (
    <div className="surface flex flex-wrap items-center justify-between gap-3 p-5">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-lg font-semibold tracking-tight text-fg">{service.name}</h2>
          <Badge tone="neutral">Mã: {service.code}</Badge>
        </div>
        <p className="mt-1 text-sm text-fg-muted">
          {service.description || 'Không có mô tả cho loại dịch vụ này.'}
        </p>
      </div>

      <div className="flex gap-2">
        {canAdd && (
          <button type="button" onClick={onAddPackage} className="gap-1.5 btn btn-soft" title={'Thêm gói dịch vụ'}>
            <IconPlus className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">Thêm gói dịch vụ</span>
          </button>
        )}
        {canDelete && (
          <button type="button" onClick={onDelete} className="gap-1.5 btn btn-danger" title={'Xóa loại dịch vụ'}>
            <IconTrash2 className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">Xóa loại dịch vụ</span>
          </button>
        )}
      </div>
    </div>
  )
}