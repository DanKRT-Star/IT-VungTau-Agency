import { Pencil as IconPencil, Save as IconSave, X as IconX } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { FormProvider, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import type { Customer, SupportStaff } from '../../types/customer'
import { customerDetailSchema } from '../../schemas/forms'
import { useAuthStore } from '../../stores/useAuthStore'
import { getCustomerSupportStaff, getCustomerSupportStaffIds } from '../../utils/supportStaff'
import {
  CustomerIdentityFields,
  CustomerTypeSelect,
} from './CustomerTypeField'
import { CustomerSupportStaffFields } from './CustomerSupportStaffFields'
import { hasPermission, PERM } from '../../utils/permissions'

type CustomerDetailValues = z.infer<typeof customerDetailSchema>

interface Props {
  customer: Customer
  projectCount: number
  isEditing: boolean
  loading: boolean
  onStartEdit?: () => void
  onCancelEdit: () => void
  onSave: (values: CustomerDetailValues) => Promise<void>
}

const buildDefaults = (customer: Customer): CustomerDetailValues => ({
  customerType: customer.customerType ?? 'individual',
  fullName: customer.fullName || '',
  phone: customer.phone || '',
  email: customer.email || '',
  address: customer.address || '',
  cccd: customer.cccd || '',
  taxCode: customer.taxCode || '',
  representativeName: customer.representativeName || '',
  representativePhone: customer.representativePhone || '',
  ...getCustomerSupportStaffIds(customer),
  note: '',
})

export function CustomerInfoCard({
  customer,
  projectCount,
  isEditing,
  loading,
  onStartEdit,
  onCancelEdit,
  onSave,
}: Props) {
  // Chỉ người có quyền "Xem mọi khách hàng" mới được chọn / đổi nhân viên phụ trách
  const canAssignSupport = useAuthStore((s) => hasPermission(s.user, PERM.customerViewAll))

  const methods = useForm<CustomerDetailValues>({
    resolver: zodResolver(customerDetailSchema),
    defaultValues: buildDefaults(customer),
  })

  const { register, handleSubmit, reset, control } = methods
  const isBusinessForm = useWatch({ control, name: 'customerType' }) === 'business'

  useEffect(() => {
    if (!isEditing) return
    reset(buildDefaults(customer))
  }, [isEditing, customer, reset])

  const isBusiness = customer.customerType === 'business'
  const { pm, sales } = getCustomerSupportStaff(customer)
  const currentStaff = useMemo(
    () =>
      (customer.supportStaffIds ?? []).filter(
        (item): item is SupportStaff => typeof item === 'object' && item !== null
      ),
    [customer.supportStaffIds]
  )

  return (
    <div className="surface p-6">
      {!isEditing ? (
        <div className="space-y-5">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-success/10 text-xl font-semibold text-success ring-1 ring-success/25">
                {customer.fullName.charAt(0).toUpperCase()}
              </div>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-fg">
                  {customer.fullName}
                </h1>
                <p className="mt-0.5 text-sm text-fg-muted">
                  {customer.phone || 'Chưa có SĐT'}
                  {customer.email ? ` · ${customer.email}` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {onStartEdit && (
                <button type="button" onClick={onStartEdit} className="gap-1.5 btn btn-warning" title={'Chỉnh sửa thông tin'}>
                  <IconPencil className="size-4 shrink-0" aria-hidden />
                  <span className="max-sm:sr-only">Chỉnh sửa thông tin</span>
                </button>
              )}
              <div className="rounded-xl border border-line bg-subtle/60 px-4 py-2.5 text-sm text-fg-soft">
                Tổng số dự án:{' '}
                <strong className="font-semibold text-fg tabular-nums">
                  {projectCount}
                </strong>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-line pt-4 text-sm sm:grid-cols-2">
            <div>
              <span className="text-fg-muted">Loại khách hàng: </span>
              <span className="text-fg">{isBusiness ? 'Doanh nghiệp' : 'Cá nhân'}</span>
            </div>

            {isBusiness ? (
              <>
                <div>
                  <span className="text-fg-muted">Mã số thuế: </span>
                  <span className="text-fg tabular-nums">{customer.taxCode || '-'}</span>
                </div>
                <div>
                  <span className="text-fg-muted">Người đại diện: </span>
                  <span className="text-fg">{customer.representativeName || '-'}</span>
                </div>
                <div>
                  <span className="text-fg-muted">SĐT người đại diện: </span>
                  <span className="text-fg tabular-nums">
                    {customer.representativePhone || '-'}
                  </span>
                </div>
              </>
            ) : (
              <div>
                <span className="text-fg-muted">CCCD: </span>
                <span className="text-fg tabular-nums">{customer.cccd || '-'}</span>
              </div>
            )}

            <div>
              <span className="text-fg-muted">Địa chỉ: </span>
              <span className="text-fg">{customer.address || '-'}</span>
            </div>

            <div>
              <span className="text-fg-muted">PM phụ trách: </span>
              <span className="text-fg">
                {pm ? `${pm.displayName}${pm.phone ? ` (${pm.phone})` : ''}` : 'Chưa phân công'}
              </span>
            </div>
            <div>
              <span className="text-fg-muted">Nhân viên kinh doanh: </span>
              <span className="text-fg">
                {sales
                  ? `${sales.displayName}${sales.phone ? ` (${sales.phone})` : ''}`
                  : 'Chưa phân công'}
              </span>
            </div>
          </div>
        </div>
      ) : (
        <FormProvider {...methods}>
          <form onSubmit={handleSubmit(onSave)} className="space-y-4">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h2 className="text-base font-semibold text-fg">
                Chỉnh Sửa Thông Tin Khách Hàng
              </h2>
              <button
                type="button"
                onClick={onCancelEdit}
                className="text-xs font-medium text-fg-muted transition-colors hover:text-fg"
              >
                Hủy
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <CustomerTypeSelect />
              <div>
                <label className="label">
                  {isBusinessForm ? 'Tên doanh nghiệp' : 'Họ và tên'}
                </label>
                <input required {...register('fullName')} className="field" />
              </div>
              <div>
                <label className="label">Số điện thoại</label>
                <input required {...register('phone')} className="field" />
              </div>
              <div>
                <label className="label">Email</label>
                <input required type="email" {...register('email')} className="field" />
              </div>
              <div>
                <label className="label">Địa chỉ</label>
                <input {...register('address')} className="field" />
              </div>

              <CustomerIdentityFields />

              <div className="sm:col-span-2 lg:col-span-3">
                <CustomerSupportStaffFields readOnly={!canAssignSupport} currentStaff={currentStaff} />
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <label className="label">Ghi chú</label>
                <input
                  {...register('note')}
                  placeholder="Ghi chú thêm về khách hàng..."
                  className="field"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={onCancelEdit} className="gap-1.5 btn btn-ghost">
                <IconX className="size-4 shrink-0" aria-hidden />
                <span>Hủy</span>
              </button>
              <button type="submit" disabled={loading} className="gap-1.5 btn btn-primary" title={loading ? 'Đang lưu...' : 'Lưu thông tin'}>
                <IconSave className="size-4 shrink-0" aria-hidden />
                <span className="max-sm:sr-only">{loading ? 'Đang lưu...' : 'Lưu thông tin'}</span>
              </button>
            </div>
          </form>
        </FormProvider>
      )}
    </div>
  )
}