import { useFormContext, useWatch } from 'react-hook-form'
import type { CustomerFormValues } from '../../schemas/forms'

function FieldError({ message }: { message?: string }) {
  if (!message) return null
  return (
    <p role="alert" className="mt-1 text-xs text-danger">
      {message}
    </p>
  )
}

export function CustomerTypeSelect() {
  const { register } = useFormContext<CustomerFormValues>()
  return (
    <div>
      <label className="label">Loại khách hàng</label>
      <select aria-label="Loại khách hàng" {...register('customerType')} className="field">
        <option value="individual">Cá nhân</option>
        <option value="business">Doanh nghiệp</option>
      </select>
    </div>
  )
}

export function CustomerIdentityFields() {
  const {
    register,
    control,
    formState: { errors },
  } = useFormContext<CustomerFormValues>()
  const isBusiness = useWatch({ control, name: 'customerType' }) === 'business'

  if (!isBusiness) {
    return (
      <div>
        <label className="label">CCCD</label>
        <input
          inputMode="numeric"
          maxLength={12}
          placeholder="Số căn cước công dân"
          {...register('cccd')}
          className="field"
        />
        <FieldError message={errors.cccd?.message} />
      </div>
    )
  }

  return (
    <>
      <div>
        <label className="label">Mã số thuế</label>
        <input placeholder="Mã số thuế" {...register('taxCode')} className="field" />
        <FieldError message={errors.taxCode?.message} />
      </div>
      <div>
        <label className="label">Người đại diện</label>
        <input
          placeholder="Tên người đại diện"
          {...register('representativeName')}
          className="field"
        />
        <FieldError message={errors.representativeName?.message} />
      </div>
      <div>
        <label className="label">SĐT người đại diện</label>
        <input
          placeholder="Số điện thoại người đại diện"
          {...register('representativePhone')}
          className="field"
        />
        <FieldError message={errors.representativePhone?.message} />
      </div>
    </>
  )
}