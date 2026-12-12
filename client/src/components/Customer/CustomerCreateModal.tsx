import { FormProvider, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useCustomerStore } from '../../stores/useCustomerStore'
import { customerSchema, type CustomerFormValues } from '../../schemas/forms'
import { FormModal } from '../ui/FormModal'
import { CustomerIdentityFields, CustomerTypeSelect } from './CustomerTypeField'

interface Props {
  onClose: () => void
}

export function CreateCustomerModal({ onClose }: Props) {
  const { createCustomer, loading } = useCustomerStore()
  const methods = useForm<CustomerFormValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      customerType: 'individual',
      fullName: '',
      phone: '',
      email: '',
      address: '',
      cccd: '',
      taxCode: '',
      representativeName: '',
      representativePhone: '',
    },
  })
  const { register, handleSubmit, control } = methods
  const isBusiness = useWatch({ control, name: 'customerType' }) === 'business'

  const submitCustomer = async (form: CustomerFormValues) => {
    const created = await createCustomer(form)
    if (created) onClose()
  }

  return (
    <FormModal title="Thêm khách hàng" onClose={onClose} maxWidth="max-w-lg">
      <FormProvider {...methods}>
        <form onSubmit={handleSubmit(submitCustomer)} className="space-y-3">
          <CustomerTypeSelect />

          <div>
            <label className="label">{isBusiness ? 'Tên doanh nghiệp' : 'Họ tên'}</label>
            <input
              required
              placeholder={isBusiness ? 'Tên doanh nghiệp' : 'Họ tên khách hàng'}
              {...register('fullName')}
              className="field"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Số điện thoại</label>
              <input
                required
                placeholder="Số điện thoại"
                {...register('phone')}
                className="field"
              />
            </div>
            <div>
              <label className="label">Email</label>
              <input
                required
                type="email"
                placeholder="Email"
                {...register('email')}
                className="field"
              />
            </div>
          </div>

          <div>
            <label className="label">Địa chỉ</label>
            <input placeholder="Địa chỉ" {...register('address')} className="field" />
          </div>

          <CustomerIdentityFields />

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="btn btn-ghost text-sm">
              Hủy
            </button>
            <button type="submit" disabled={loading} className="btn btn-primary text-sm">
              {loading ? 'Đang lưu...' : 'Thêm khách hàng'}
            </button>
          </div>
        </form>
      </FormProvider>
    </FormModal>
  )
}