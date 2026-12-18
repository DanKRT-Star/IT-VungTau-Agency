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
              <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-rev/10 text-xl font-semibold text-rev ring-1 ring-rev/25">
                {customer.fullName.charAt(0).toUpperCase()}
              </div>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-mist-100">
                  {customer.fullName}
                </h1>
                <p className="mt-0.5 text-sm text-mist-400">
                  {customer.phone || 'Chưa có SĐT'}
                  {customer.email ? ` · ${customer.email}` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {onStartEdit && (
                <button type="button" onClick={onStartEdit} className="btn btn-warning">
                  Chỉnh sửa thông tin
                </button>
              )}
              <div className="rounded-xl border border-ink-700 bg-ink-900/60 px-4 py-2.5 text-sm text-mist-300">
                Tổng số dự án:{' '}
                <strong className="font-semibold text-mist-100 tabular-nums">
                  {projectCount}
                </strong>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-ink-700 pt-4 text-sm sm:grid-cols-2">
            <div>
              <span className="text-mist-400">Loại khách hàng: </span>
              <span className="text-mist-100">{isBusiness ? 'Doanh nghiệp' : 'Cá nhân'}</span>
            </div>

            {isBusiness ? (
              <>
                <div>
                  <span className="text-mist-400">Mã số thuế: </span>
                  <span className="text-mist-100 tabular-nums">{customer.taxCode || '-'}</span>
                </div>
                <div>
                  <span className="text-mist-400">Người đại diện: </span>
                  <span className="text-mist-100">{customer.representativeName || '-'}</span>
                </div>
                <div>
                  <span className="text-mist-400">SĐT người đại diện: </span>
                  <span className="text-mist-100 tabular-nums">
                    {customer.representativePhone || '-'}
                  </span>
                </div>
              </>
            ) : (
              <div>
                <span className="text-mist-400">CCCD: </span>
                <span className="text-mist-100 tabular-nums">{customer.cccd || '-'}</span>
              </div>
            )}

            <div>
              <span className="text-mist-400">Địa chỉ: </span>
              <span className="text-mist-100">{customer.address || '-'}</span>
            </div>

            <div>
              <span className="text-mist-400">PM phụ trách: </span>
              <span className="text-mist-100">
                {pm ? `${pm.displayName}${pm.phone ? ` (${pm.phone})` : ''}` : 'Chưa phân công'}
              </span>
            </div>
            <div>
              <span className="text-mist-400">Nhân viên kinh doanh: </span>
              <span className="text-mist-100">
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
            <div className="flex items-center justify-between border-b border-ink-700 pb-3">
              <h2 className="text-base font-semibold text-mist-100">
                Chỉnh Sửa Thông Tin Khách Hàng
              </h2>
              <button
                type="button"
                onClick={onCancelEdit}
                className="text-xs font-medium text-mist-400 transition-colors hover:text-mist-100"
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
              <button type="button" onClick={onCancelEdit} className="btn btn-ghost">
                Hủy
              </button>
              <button type="submit" disabled={loading} className="btn btn-primary">
                {loading ? 'Đang lưu...' : 'Lưu thông tin'}
              </button>
            </div>
          </form>
        </FormProvider>
      )}
    </div>
  )
}