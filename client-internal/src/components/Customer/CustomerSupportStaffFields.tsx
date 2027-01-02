import { useEffect, useMemo, useState } from 'react'
import { Controller, useFormContext, useWatch } from 'react-hook-form'
import { customerService, type SupportStaffOptions } from '../../services/customerService'
import { SearchableSelect } from '../ui/SearchAbleSelect'
import type { CustomerFormValues } from '../../schemas/forms'
import type { SupportStaff } from '../../types/customer'

interface Option {
  value: string
  label: string
  subLabel: string
}

interface Props {
  // Chỉ admin được đổi nhân viên phụ trách (backend trả 403 với vai trò khác) nên các vai trò khác chỉ xem
  readOnly?: boolean
  // Nhân viên đang phụ trách (đã populate) để hiển thị ngay cả khi không tải được danh sách nhân sự
  currentStaff?: SupportStaff[]
  hint?: string
}

interface PersonFieldProps {
  name: 'pmId' | 'salesId'
  label: string
  placeholder: string
  emptyLabel: string
  options: Option[]
  readOnly: boolean
}

function PersonField({ name, label, placeholder, emptyLabel, options, readOnly }: PersonFieldProps) {
  const {
    control,
    formState: { errors },
  } = useFormContext<CustomerFormValues>()
  const value = useWatch({ control, name })
  const error = errors[name]

  return (
    <div>
      <label className="label">{label}</label>
      {readOnly ? (
        <input
          disabled
          aria-label={label}
          value={options.find((o) => o.value === value)?.label ?? 'Chưa phân công'}
          className="field"
        />
      ) : (
        <Controller
          name={name}
          control={control}
          render={({ field }) => (
            <SearchableSelect
              ariaLabel={label}
              placeholder={placeholder}
              emptyOptionLabel={emptyLabel}
              options={options}
              value={field.value ?? ''}
              onChange={field.onChange}
            />
          )}
        />
      )}
      {error && <p className="mt-1 text-xs text-danger">{error.message}</p>}
    </div>
  )
}

const NO_STAFF: SupportStaff[] = []

const buildOptions = (
  role: 'pm' | 'sales',
  currentStaff: SupportStaff[],
  fetched: SupportStaffOptions
): Option[] => {
  const map = new Map<string, Option>()
  for (const s of currentStaff) {
    if ((s.supportRole ?? s.role) === role) {
      map.set(s._id, { value: s._id, label: s.displayName, subLabel: s.phone ?? '' })
    }
  }
  for (const s of fetched[role]) {
    map.set(s._id, { value: s._id, label: s.displayName, subLabel: s.phone ?? '' })
  }
  return [...map.values()]
}

export function CustomerSupportStaffFields({
  readOnly = false,
  currentStaff = NO_STAFF,
  hint,
}: Props) {
  const [fetched, setFetched] = useState<SupportStaffOptions>({ pm: [], sales: [] })
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    if (readOnly) return
    let cancelled = false
    customerService
      .fetchSupportStaffOptions()
      .then((data) => {
        if (!cancelled) setFetched(data)
      })
      .catch(() => {
        if (!cancelled) setLoadError('Không tải được danh sách nhân viên phụ trách.')
      })
    return () => {
      cancelled = true
    }
  }, [readOnly])

  const pmOptions = useMemo(() => buildOptions('pm', currentStaff, fetched), [fetched, currentStaff])
  const salesOptions = useMemo(
    () => buildOptions('sales', currentStaff, fetched),
    [fetched, currentStaff]
  )

  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <PersonField
          name="pmId"
          label="Kĩ thuật phụ trách"
          placeholder="Nhập tên kĩ thuật phụ trách..."
          emptyLabel="-- Chọn kĩ thuật phụ trách --"
          options={pmOptions}
          readOnly={readOnly}
        />
        <PersonField
          name="salesId"
          label="Nhân viên kinh doanh"
          placeholder="Nhập tên nhân viên kinh doanh..."
          emptyLabel="-- Chọn kinh doanh --"
          options={salesOptions}
          readOnly={readOnly}
        />
      </div>
      {loadError && <p className="text-xs text-danger">{loadError}</p>}
      {readOnly && (
        <p className="text-xs text-fg-muted">Chỉ admin được thay đổi nhân viên phụ trách.</p>
      )}
      {!readOnly && hint && <p className="text-xs text-fg-muted">{hint}</p>}
    </div>
  )
}