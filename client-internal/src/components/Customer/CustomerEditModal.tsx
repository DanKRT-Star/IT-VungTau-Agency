import { Save as IconSave, X as IconX } from 'lucide-react'
import { FormProvider, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useCustomerStore } from '../../stores/useCustomerStore'
import type { Customer, SupportStaff } from '../../types/customer'
import { useAuthStore } from '../../stores/useAuthStore'
import { customerSchema, type CustomerFormValues } from '../../schemas/forms'
import { FormModal } from '../ui/FormModal'
import { CustomerIdentityFields, CustomerTypeSelect } from './CustomerTypeField'
import { buildSupportStaffIds, getCustomerSupportStaffIds } from '../../utils/supportStaff'
import { CustomerSupportStaffFields } from './CustomerSupportStaffFields'
import { hasPermission, PERM } from '../../utils/permissions'

interface Props {
  customer: Customer | null
  onClose: () => void
}

interface EditFormProps {
  customer: Customer
  onClose: () => void
}

function CustomerEditForm({ customer, onClose }: EditFormProps) {
  const { updateCustomer, loading, error } = useCustomerStore()
  // Chỉ người có quyền "Xem mọi khách hàng" mới được chọn / đổi nhân viên phụ trách
  const canAssignSupport = useAuthStore((s) => hasPermission(s.user, PERM.customerViewAll))
  const canManagePortalAccounts = useAuthStore((s) =>
    hasPermission(s.user, PERM.customerAccountManage)
  )
  const lockPortalEmail = Boolean(customer.username) && !canManagePortalAccounts
  const currentStaff = (customer.supportStaffIds ?? []).filter(
    (item): item is SupportStaff => typeof item === 'object' && item !== null
  )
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
      ...getCustomerSupportStaffIds(customer),
    },
  })
  const { register, handleSubmit, control } = methods
  const isBusiness = useWatch({ control, name: 'customerType' }) === 'business'

  const submitCustomer = async ({ pmId, salesId, email, ...rest }: CustomerFormValues) => {
    await updateCustomer(customer._id, {
      ...rest,
      ...(lockPortalEmail ? {} : { email }),
      ...(canAssignSupport && pmId && salesId ? { supportStaffIds: buildSupportStaffIds(pmId, salesId) } : {}),
    })
    if (!useCustomerStore.getState().error) onClose()
  }

  return (
    <FormModal title="Sửa thông tin khách hàng" onClose={onClose} maxWidth="max-w-lg" busy={loading}>
      <FormProvider {...methods}>
        <form onSubmit={handleSubmit(submitCustomer)} className="space-y-3">
          {error && (
            <div role="alert" className="alert-error py-2 text-xs">
              {error}
            </div>
          )}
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
                disabled={lockPortalEmail}
                title={
                  lockPortalEmail
                    ? 'Chỉ người có quyền quản lý tài khoản portal mới được đổi email nhận OTP.'
                    : undefined
                }
                {...register('email')}
                className="field disabled:cursor-not-allowed disabled:opacity-60"
              />
              {lockPortalEmail && (
                <p className="mt-1 text-[11px] text-fg-muted">
                  Khách đã có tài khoản portal — cần quyền quản lý tài khoản để đổi email nhận OTP.
                </p>
              )}
            </div>
          </div>

          <div>
            <label className="label">Địa chỉ</label>
            <input placeholder="Địa chỉ" {...register('address')} className="field" />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <CustomerIdentityFields />
          </div>

          <CustomerSupportStaffFields readOnly={!canAssignSupport} currentStaff={currentStaff} />

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="gap-1.5 btn btn-ghost text-sm">
              <IconX className="size-4 shrink-0" aria-hidden />
              <span>Hủy</span>
            </button>
            <button type="submit" disabled={loading} className="gap-1.5 btn btn-primary text-sm" title={loading ? 'Đang lưu...' : 'Lưu thay đổi'}>
              <IconSave className="size-4 shrink-0" aria-hidden />
              <span className="max-sm:sr-only">{loading ? 'Đang lưu...' : 'Lưu thay đổi'}</span>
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