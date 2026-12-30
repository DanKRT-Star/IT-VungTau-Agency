import { Plus as IconPlus, X as IconX } from 'lucide-react'
import { FormProvider, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useCustomerStore } from '../../stores/useCustomerStore'
import { customerCreateSchema, type CustomerFormValues } from '../../schemas/forms'
import { useAuthStore } from '../../stores/useAuthStore'
import { buildSupportStaffIds } from '../../utils/supportStaff'
import { CustomerSupportStaffFields } from './CustomerSupportStaffFields'
import { FormModal } from '../ui/FormModal'
import { CustomerIdentityFields, CustomerTypeSelect } from './CustomerTypeField'
import { hasPermission, PERM } from '../../utils/permissions'

interface Props {
  onClose: () => void
}

export function CreateCustomerModal({ onClose }: Props) {
  const { createCustomer, loading } = useCustomerStore()
  // Chỉ người có quyền "Xem mọi khách hàng" mới được chọn / đổi nhân viên phụ trách
  const canAssignSupport = useAuthStore((s) => hasPermission(s.user, PERM.customerViewAll))
  const methods = useForm<CustomerFormValues>({
    resolver: zodResolver(customerCreateSchema),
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
      pmId: '',
      salesId: '',
    },
  })
  const { register, handleSubmit, control } = methods
  const isBusiness = useWatch({ control, name: 'customerType' }) === 'business'

  const submitCustomer = async ({ pmId, salesId, ...rest }: CustomerFormValues) => {
    const created = await createCustomer({
      ...rest,
      supportStaffIds: buildSupportStaffIds(pmId, salesId),
    })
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

          <CustomerSupportStaffFields
            hint={
              canAssignSupport
                ? undefined
                : 'Bạn phải là kĩ thuật phụ trách hoặc nhân viên kinh doanh phụ trách khách hàng này.'
            }
          />

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="gap-1.5 btn btn-ghost text-sm">
              <IconX className="size-4 shrink-0" aria-hidden />
              <span>Hủy</span>
            </button>
            <button type="submit" disabled={loading} className="gap-1.5 btn btn-primary text-sm" title={loading ? 'Đang lưu...' : 'Thêm khách hàng'}>
              <IconPlus className="size-4 shrink-0" aria-hidden />
              <span className="max-sm:sr-only">{loading ? 'Đang lưu...' : 'Thêm khách hàng'}</span>
            </button>
          </div>
        </form>
      </FormProvider>
    </FormModal>
  )
}