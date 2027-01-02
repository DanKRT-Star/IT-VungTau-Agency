import { Plus as IconPlus, X as IconX } from 'lucide-react'
import { useEffect } from 'react'
import { usePermissions } from '../../hooks/usePermissions'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useVendorStore } from '../../stores/useVendorStore'
import { vendorSchema } from '../../schemas/forms'
import { FormModal } from '../ui/FormModal'
import { VendorSupporterFields } from './VendorSupporterFields'
import type { z } from 'zod'

type VendorFormValues = z.infer<typeof vendorSchema>

interface Props {
  onClose: () => void
}

export function VendorCreateModal({ onClose }: Props) {
  const { canViewSupporters } = usePermissions()
  const { supporters, fetchSupporters, createVendor, loading, error } = useVendorStore()

  useEffect(() => {
    if (canViewSupporters && supporters.length === 0) void fetchSupporters()
  }, [canViewSupporters, supporters.length, fetchSupporters])
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<VendorFormValues>({
    resolver: zodResolver(vendorSchema),
    defaultValues: {
      name: '',
      taxCode: '',
      address: '',
      pmSupporterId: '',
      salesSupporterId: '',
    },
  })

  const submitVendor = async ({ pmSupporterId, salesSupporterId, ...rest }: VendorFormValues) => {
    await createVendor({
      ...rest,
      supporterIds: [pmSupporterId, salesSupporterId],
    })
    if (!useVendorStore.getState().error) onClose()
  }

  return (
    <FormModal title="Thêm nhà cung cấp" onClose={onClose}>
      <form onSubmit={handleSubmit(submitVendor)} className="space-y-3">
        {error && (
          <div role="alert" className="alert-error py-2 text-xs">
            {error}
          </div>
        )}

        <div>
          <label className="label">Tên nhà cung cấp</label>
          <input
            required
            aria-label="Tên nhà cung cấp"
            placeholder="VD: Mắt Bão, AZDIGI"
            {...register('name')}
            className="field"
          />
          {errors.name && <p className="mt-1 text-xs text-danger">{errors.name.message}</p>}
        </div>

        <div>
          <label className="label">Mã số thuế</label>
          <input
            required
            aria-label="Mã số thuế"
            placeholder="Mã số thuế"
            {...register('taxCode')}
            className="field"
          />
          {errors.taxCode && <p className="mt-1 text-xs text-danger">{errors.taxCode.message}</p>}
        </div>

        <VendorSupporterFields control={control} errors={errors} supporters={supporters} />

        <div>
          <label className="label">Địa chỉ</label>
          <input
            aria-label="Địa chỉ"
            placeholder="Địa chỉ"
            {...register('address')}
            className="field"
          />
          {errors.address && <p className="mt-1 text-xs text-danger">{errors.address.message}</p>}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="gap-1.5 btn btn-ghost text-sm">
            <IconX className="size-4 shrink-0" aria-hidden />
            <span>Hủy</span>
          </button>
          <button type="submit" disabled={loading} className="gap-1.5 btn btn-primary text-sm" title={loading ? 'Đang lưu...' : 'Thêm nhà cung cấp'}>
            <IconPlus className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">{loading ? 'Đang lưu...' : 'Thêm nhà cung cấp'}</span>
          </button>
        </div>
      </form>
    </FormModal>
  )
}