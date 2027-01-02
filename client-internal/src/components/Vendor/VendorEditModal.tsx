import { Save as IconSave, X as IconX } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { usePermissions } from '../../hooks/usePermissions'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { useVendorStore } from '../../stores/useVendorStore'
import { vendorEditSchema } from '../../schemas/forms'
import { getVendorSupporters } from '../../utils/supportStaff'
import type { Supporter, Vendor } from '../../types/vendor'
import { FormModal } from '../ui/FormModal'
import { VendorSupporterFields } from './VendorSupporterFields'

type VendorEditValues = z.infer<typeof vendorEditSchema>

interface Props {
  vendor: Vendor | null
  onClose: () => void
}

interface EditFormProps {
  vendor: Vendor
  onClose: () => void
}

function VendorEditForm({ vendor, onClose }: EditFormProps) {
  const { canViewSupporters } = usePermissions()
  const { supporters, fetchSupporters, updateVendor, loading, error } = useVendorStore()

  useEffect(() => {
    if (canViewSupporters && supporters.length === 0) void fetchSupporters()
  }, [canViewSupporters, supporters.length, fetchSupporters])

  // Gộp người hỗ trợ đang gán (đã populate sẵn trong vendor) với danh sách đầy đủ để ô chọn luôn hiển thị đúng người hiện tại
  const supporterList = useMemo(() => {
    const map = new Map<string, Supporter>()
    for (const item of vendor.supporterIds ?? []) {
      if (typeof item === 'object' && item !== null) map.set(item._id, item)
    }
    for (const s of supporters) map.set(s._id, s)
    return [...map.values()]
  }, [vendor.supporterIds, supporters])

  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<VendorEditValues>({
    resolver: zodResolver(vendorEditSchema),
    defaultValues: (() => {
      const { pm, sales } = getVendorSupporters(vendor)
      return {
        name: vendor.name || '',
        taxCode: vendor.taxCode || '',
        address: vendor.address || '',
        pmSupporterId: pm?._id ?? '',
        salesSupporterId: sales?._id ?? '',
      }
    })(),
  })

  const submitVendor = async ({
    name,
    taxCode,
    address,
    pmSupporterId,
    salesSupporterId,
  }: VendorEditValues) => {
    await updateVendor(vendor._id, {
      name,
      taxCode: taxCode.trim(),
      address: address.trim(),
      ...(pmSupporterId && salesSupporterId
        ? { supporterIds: [pmSupporterId, salesSupporterId] }
        : {}),
    })
    if (!useVendorStore.getState().error) onClose()
  }

  return (
    <FormModal title="Sửa nhà cung cấp" onClose={onClose} maxWidth="max-w-lg">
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
          {errors.taxCode && (
            <p className="mt-1 text-xs text-danger">{errors.taxCode.message}</p>
          )}
        </div>

        <VendorSupporterFields control={control} errors={errors} supporters={supporterList} />

        <div>
          <label className="label">Địa chỉ</label>
          <input
            aria-label="Địa chỉ"
            placeholder="Địa chỉ"
            {...register('address')}
            className="field"
          />
        </div>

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
    </FormModal>
  )
}

export function VendorEditModal({ vendor, onClose }: Props) {
  if (!vendor) return null
  // key giúp form khởi tạo lại giá trị khi đổi sang nhà cung cấp khác
  return <VendorEditForm key={vendor._id} vendor={vendor} onClose={onClose} />
}