import { useMemo } from 'react'
import { Controller, type Control, type FieldErrors } from 'react-hook-form'
import type { z } from 'zod'
import type { vendorSchema } from '../../schemas/forms'
import type { Supporter } from '../../types/vendor'
import { SearchableSelect } from '../ui/SearchAbleSelect'

type Values = z.infer<typeof vendorSchema>

interface Props {
  control: Control<Values>
  errors: FieldErrors<Values>
  supporters: Supporter[]
}

export function VendorSupporterFields({ control, errors, supporters }: Props) {
  const pmOptions = useMemo(
    () =>
      supporters
        .filter((s) => s.role === 'pm')
        .map((s) => ({ value: s._id, label: s.fullName, subLabel: s.phone })),
    [supporters]
  )
  const salesOptions = useMemo(
    () =>
      supporters
        .filter((s) => s.role === 'sales')
        .map((s) => ({ value: s._id, label: s.fullName, subLabel: s.phone })),
    [supporters]
  )

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div>
        <label className="label">PM phía nhà cung cấp</label>
        <Controller
          name="pmSupporterId"
          control={control}
          render={({ field }) => (
            <SearchableSelect
              ariaLabel="PM phía nhà cung cấp"
              placeholder="Nhập tên hoặc SĐT..."
              emptyOptionLabel="-- Chọn PM --"
              options={pmOptions}
              value={field.value ?? ''}
              onChange={field.onChange}
            />
          )}
        />
        {errors.pmSupporterId && (
          <p className="mt-1 text-xs text-red-400">{errors.pmSupporterId.message}</p>
        )}
      </div>
      <div>
        <label className="label">Kinh doanh phía nhà cung cấp</label>
        <Controller
          name="salesSupporterId"
          control={control}
          render={({ field }) => (
            <SearchableSelect
              ariaLabel="Kinh doanh phía nhà cung cấp"
              placeholder="Nhập tên hoặc SĐT..."
              emptyOptionLabel="-- Chọn kinh doanh --"
              options={salesOptions}
              value={field.value ?? ''}
              onChange={field.onChange}
            />
          )}
        />
        {errors.salesSupporterId && (
          <p className="mt-1 text-xs text-red-400">{errors.salesSupporterId.message}</p>
        )}
      </div>
    </div>
  )
}
