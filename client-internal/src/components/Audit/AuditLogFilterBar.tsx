import { Filter as IconFilter } from 'lucide-react'
import type { UseFormRegister } from 'react-hook-form'
import type { z } from 'zod'
import { auditFilterSchema } from '../../schemas/forms'
import { AUDIT_ACTION_LABELS } from '../../utils/auditLog'
import { ListToolbar } from '../ui/ListToolbar'

type AuditFilterValues = z.infer<typeof auditFilterSchema>

interface Props {
  query: string
  onQueryChange: (value: string) => void
  register: UseFormRegister<AuditFilterValues>
  loading: boolean
  onSubmit: () => void
}

export function AuditLogFilterBar({
  query,
  onQueryChange,
  register,
  loading,
  onSubmit,
}: Props) {
  return (
    <ListToolbar
      query={query}
      onQueryChange={onQueryChange}
      placeholder="Người thực hiện, hành động, đối tượng..."
      onSubmit={onSubmit}
    >
      <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
        Hành động
        <select {...register('action')} className="field h-10 w-auto min-w-56">
          <option value="">Tất cả hành động</option>
          {Object.entries(AUDIT_ACTION_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>

      <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
        Kết quả
        <select {...register('outcome')} className="field h-10 w-auto min-w-40">
          <option value="">Tất cả</option>
          <option value="success">Thành công</option>
          <option value="failure">Thất bại</option>
        </select>
      </label>

      <button type="submit" disabled={loading} className="gap-1.5 btn btn-primary h-10 px-4 text-sm" title={'Lọc nhật ký'}>
        <IconFilter className="size-4 shrink-0" aria-hidden />
        <span className="max-sm:sr-only">Lọc nhật ký</span>
      </button>
    </ListToolbar>
  )
}