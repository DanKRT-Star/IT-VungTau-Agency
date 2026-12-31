import {
  Briefcase,
  Building2,
  CreditCard,
  Hash,
  Mail,
  MapPin,
  Pencil as IconPencil,
  Phone,
  Save as IconSave,
  UserCheck,
  UserRound,
  Wrench,
  X as IconX,
} from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { FormProvider, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import type { Customer, SupportStaff } from '../../types/customer'
import { customerDetailSchema } from '../../schemas/forms'
import { useAuthStore } from '../../stores/useAuthStore'
import { getCustomerSupportStaff, getCustomerSupportStaffIds } from '../../utils/supportStaff'
import { Badge } from '../ui/Badge'
import { InfoCard, type InfoCardField } from '../ui/InfoCard'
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
  const canManagePortalAccounts = useAuthStore((s) =>
    hasPermission(s.user, PERM.customerAccountManage)
  )
  const lockPortalEmail = Boolean(customer.username) && !canManagePortalAccounts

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

  const fields: InfoCardField[] = [
    {
      label: 'Số điện thoại',
      value: customer.phone || 'Chưa có SĐT',
      icon: Phone,
      tabular: true,
    },
    {
      label: 'Email',
      value: customer.email || '-',
      icon: Mail,
    },
    ...(isBusiness
      ? [
          {
            label: 'Mã số thuế',
            value: customer.taxCode || '-',
            icon: Hash,
            tabular: true,
          },
          {
            label: 'Người đại diện',
            value: customer.representativeName || '-',
            icon: UserRound,
          },
          {
            label: 'SĐT người đại diện',
            value: customer.representativePhone || '-',
            icon: Phone,
            tabular: true,
          },
        ]
      : [
          {
            label: 'CCCD',
            value: customer.cccd || '-',
            icon: CreditCard,
            tabular: true,
          },
        ]),
    {
      label: 'Kĩ thuật phụ trách',
      value: pm ? `${pm.displayName}${pm.phone ? ` (${pm.phone})` : ''}` : 'Chưa phân công',
      icon: Wrench,
    },
    {
      label: 'Nhân viên kinh doanh',
      value: sales
        ? `${sales.displayName}${sales.phone ? ` (${sales.phone})` : ''}`
        : 'Chưa phân công',
      icon: Briefcase,
    },
    {
      label: 'Địa chỉ',
      value: customer.address || '-',
      icon: MapPin,
      wide: true,
    },
  ]

  if (!isEditing) {
    return (
      <InfoCard
        title={customer.fullName}
        avatarText={customer.fullName}
        avatarIcon={isBusiness ? Building2 : UserCheck}
        badge={
          <Badge tone={isBusiness ? 'warning' : 'neutral'}>
            {isBusiness ? 'Doanh nghiệp' : 'Cá nhân'}
          </Badge>
        }
        actions={
          <>
            <div className="rounded-xl border border-line bg-subtle/60 px-3.5 py-2 text-sm text-fg-soft">
              Tổng số dự án:{' '}
              <strong className="font-semibold text-fg tabular-nums">{projectCount}</strong>
            </div>
            {onStartEdit && (
              <button
                type="button"
                onClick={onStartEdit}
                className="gap-1.5 btn btn-warning"
                title="Chỉnh sửa thông tin"
              >
                <IconPencil className="size-4 shrink-0" aria-hidden />
                <span className="max-sm:sr-only">Chỉnh sửa thông tin</span>
              </button>
            )}
          </>
        }
        fields={fields}
      />
    )
  }

  return (
    <div className="surface p-5 sm:p-6">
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
                <input
                  required
                  type="email"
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
              <div>
                <label className="label">Địa chỉ</label>
                <input {...register('address')} className="field" />
              </div>

              <CustomerIdentityFields />

              <div className="sm:col-span-2 lg:col-span-3">
                <CustomerSupportStaffFields readOnly={!canAssignSupport} currentStaff={currentStaff} />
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
    </div>
  )
}