import { Pencil as IconPencil, Save as IconSave, X as IconX } from 'lucide-react'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { vendorEditSchema } from '../../schemas/forms'
import type { Supporter, Vendor } from '../../types/vendor'
import { getVendorSupporters } from '../../utils/supportStaff'
import { VendorSupporterFields } from './VendorSupporterFields'

type VendorEditValues = z.infer<typeof vendorEditSchema>

interface Props {
  vendor: Vendor
  supporters: Supporter[]
  isEditing: boolean
  loading: boolean
  onStartEdit?: () => void
  onCancelEdit: () => void
  onSave: (values: VendorEditValues) => Promise<void>
}

export function VendorInfoCard({
  vendor,
  supporters,
  isEditing,
  loading,
  onStartEdit,
  onCancelEdit,
  onSave,
}: Props) {
  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<VendorEditValues>({
    resolver: zodResolver(vendorEditSchema),
    defaultValues: { name: '', taxCode: '', address: '', pmSupporterId: '', salesSupporterId: '' },
  })

  const { pm, sales } = getVendorSupporters(vendor, supporters)

  useEffect(() => {
    if (!isEditing) return
    const current = getVendorSupporters(vendor, supporters)

    reset({
      name: vendor.name || '',
      taxCode: vendor.taxCode || '',
      address: vendor.address || '',
      pmSupporterId: current.pm?._id ?? '',
      salesSupporterId: current.sales?._id ?? '',
    })
  }, [isEditing, vendor, supporters, reset])

  return (
    <div className="surface p-6">
      {!isEditing ? (
        <>
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-success/10 text-xl font-semibold text-success ring-1 ring-success/25">
                {vendor.name.charAt(0).toUpperCase()}
              </div>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-fg">
                  {vendor.name}
                </h1>
                <p className="mt-0.5 text-sm text-fg-muted">
                  Mã số thuế:{' '}
                  <span className="font-medium text-fg-soft tabular-nums">
                    {vendor.taxCode || '-'}
                  </span>
                </p>
              </div>
            </div>

              <div className="flex flex-col gap-1 rounded-xl border border-line bg-subtle/60 px-4 py-2.5 text-sm text-fg-soft">
                <span>
                  Kĩ thuật:{' '}
                  <b className="text-fg">
                    {pm ? `${pm.fullName} (${pm.phone})` : 'Chưa phân công'}
                  </b>
                </span>
                <span>
                  Kinh doanh:{' '}
                  <b className="text-fg">
                    {sales ? `${sales.fullName} (${sales.phone})` : 'Chưa phân công'}
                  </b>
                </span>
              </div>

            <div className="flex items-center gap-2">
              {onStartEdit && (
                <button type="button" onClick={onStartEdit} className="gap-1.5 btn btn-warning" title={'Chỉnh sửa thông tin'}>
                  <IconPencil className="size-4 shrink-0" aria-hidden />
                  <span className="max-sm:sr-only">Chỉnh sửa thông tin</span>
                </button>
              )}
            </div>
          </div>

          {vendor.address && (
            <div className="mt-5 border-t border-line pt-4 text-sm">
              <span className="text-fg-muted">Địa chỉ: </span>
              <span className="text-fg">{vendor.address}</span>
            </div>
          )}
        </>
      ) : (
        <form onSubmit={handleSubmit(onSave)} className="space-y-4">
          <div className="flex items-center justify-between border-b border-line pb-3">
            <h2 className="text-base font-semibold text-fg">
              Chỉnh Sửa Thông Tin Nhà Cung Cấp
            </h2>
            <button
              type="button"
              onClick={onCancelEdit}
              className="text-xs font-medium text-fg-muted transition-colors hover:text-fg"
            >
              Hủy
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Tên nhà cung cấp</label>
              <input required {...register('name')} className="field" />
            </div>

            <div>
              <label className="label">Mã số thuế</label>
              <input {...register('taxCode')} className="field" />
            </div>

            <div>
              <label className="label">Địa chỉ</label>
              <input {...register('address')} className="field" />
            </div>

            <div className="sm:col-span-2">
              <VendorSupporterFields control={control} errors={errors} supporters={supporters} />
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
      )}
    </div>
  )
}