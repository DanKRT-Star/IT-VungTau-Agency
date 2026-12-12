import { FormProvider, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useCustomerStore } from '../../stores/useCustomerStore'
import type { Customer } from '../../types/customer'
import { customerSchema, type CustomerFormValues } from '../../schemas/forms'
import { FormModal } from '../ui/FormModal'
import { CustomerIdentityFields, CustomerTypeSelect } from './CustomerTypeField'

interface Props {
  customer: Customer | null
  onClose: () => void
}

interface EditFormProps {
  customer: Customer
  onClose: () => void
}

function CustomerEditForm({ customer, onClose }: EditFormProps) {
  const { updateCustomer, loading } = useCustomerStore()
  const methods = useForm<CustomerFormValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      customerType: customer.customerType ?? 'individual',
      fullName: customer.fullName,
      phone: customer.phone,
      email: customer.email,
      address: customer.address || '',
      cccd: customer.cccd || '',
      taxCode: customer.taxCode || '',
      representativeName: customer.representativeName || '',
      representativePhone: customer.representativePhone || '',
    },
  })
  const { register, handleSubmit, control } = methods
  const isBusiness = useWatch({ control, name: 'customerType' }) === 'business'

  const submitCustomer = async (form: CustomerFormValues) => {
    await updateCustomer(customer._id, form)
    if (!useCustomerStore.getState().error) onClose()
  }

  return (
    <FormModal title="Sửa thông tin khách hàng" onClose={onClose} maxWidth="max-w-lg">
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

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <CustomerIdentityFields />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="btn btn-ghost text-sm">
              Hủy
            </button>
            <button type="submit" disabled={loading} className="btn btn-primary text-sm">
              {loading ? 'Đang lưu...' : 'Lưu thay đổi'}
            </button>
          </div>
        </form>
      </FormProvider>
    </FormModal>
  )
}

export function CustomerEditModal({ customer, onClose }: Props) {
  if (!customer) return null
  // key giúp form khởi tạo lại giá trị khi đổi sang khách hàng khác
  return <CustomerEditForm key={customer._id} customer={customer} onClose={onClose} />
}