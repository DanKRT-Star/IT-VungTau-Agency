import { X as IconX } from 'lucide-react'
import { useState, useMemo } from 'react'
import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useServiceStore } from '../../stores/useServiceStore'
import { useVendorStore } from '../../stores/useVendorStore'
import type { ServiceCatalog, ServicePackage } from '../../types/service'
import { packageSchema } from '../../schemas/forms'
import { FormModal } from '../ui/FormModal'
import { SearchableSelect } from '../ui/SearchAbleSelect'
import type { z } from 'zod'

type PackageFormValues = z.infer<typeof packageSchema>

interface Props {
  service: ServiceCatalog | null
  /** Nếu có: mở modal ở trạng thái cập nhật gói này. Nếu null: trạng thái tạo mới */
  initialPackageId?: string | null
  onClose: () => void
}

interface ModalContentProps {
  service: ServiceCatalog
  initialPackageId: string | null
  onClose: () => void
}

const getEmptyForm = (defaultVendorId = '') => ({
  vendorId: defaultVendorId,
  packageName: '',
  costPrice: 0,
  sellingPrice: 0,
  vatRate: 8,
  unitPeriod: 'YEAR' as 'MONTH' | 'YEAR',
})

const packageToForm = (pkg: ServicePackage, defaultVendorId = '') => ({
  vendorId:
    typeof pkg.vendorId === 'object' && pkg.vendorId !== null
      ? pkg.vendorId._id
      : pkg.vendorId || defaultVendorId,
  packageName: pkg.packageName,
  costPrice: pkg.costPrice,
  sellingPrice: pkg.sellingPrice,
  vatRate: pkg.vatRate,
  unitPeriod: pkg.unitPeriod,
})

function ServicePackageModalContent({ service, initialPackageId, onClose }: ModalContentProps) {
  const { addPackage, updatePackage, loading } = useServiceStore()
  const { vendors } = useVendorStore()
  const [formError, setFormError] = useState('')

  const defaultVendorId = vendors[0]?._id || ''

  const editingPackage = initialPackageId
    ? service.packages.find((p) => p._id === initialPackageId)
    : undefined

  const isEditing = Boolean(editingPackage?._id)

  const { register, control, handleSubmit, reset } = useForm<PackageFormValues>({
    resolver: zodResolver(packageSchema),
    defaultValues: editingPackage
      ? packageToForm(editingPackage, defaultVendorId)
      : getEmptyForm(defaultVendorId),
  })

  const vendorOptions = useMemo(
    () =>
      vendors.map((v) => ({
        value: v._id,
        label: v.name,
        keywords: v.taxCode,
      })),
    [vendors]
  )

  const submitPackage = async (pkgForm: PackageFormValues) => {
    setFormError('')

    if (!pkgForm.vendorId) {
      setFormError('Vui lòng chọn nhà cung cấp.')
      return
    }
    if (pkgForm.sellingPrice < pkgForm.costPrice) {
      const ok = window.confirm('Giá bán đang thấp hơn giá vốn (bán lỗ). Vẫn lưu?')
      if (!ok) return
    }

    const payload = { ...pkgForm, vendorId: pkgForm.vendorId }

    if (isEditing && editingPackage?._id) {
      await updatePackage(service._id, editingPackage._id, payload)
    } else {
      await addPackage(service._id, payload)
    }

    // Store nuốt lỗi và ghi vào error, nên phải kiểm tra lại ở đây
    const storeError = useServiceStore.getState().error
    if (storeError) {
      setFormError(storeError)
      return
    }

    if (isEditing) {
      onClose()
    } else {
      // Giữ modal mở để thêm nhiều gói liên tiếp, giữ nguyên NCC đang chọn
      reset({ ...pkgForm, packageName: '', costPrice: 0, sellingPrice: 0 })
    }
  }

  return (
    <FormModal
      title={`${isEditing ? 'Sửa gói dịch vụ' : 'Thêm gói dịch vụ'}: ${service.name}`}
      onClose={onClose}
      maxWidth="max-w-xl"
    >
      <form
        onSubmit={handleSubmit(submitPackage)}
        className="grid grid-cols-1 gap-3 sm:grid-cols-2"
      >
        {formError && (
          <div role="alert" className="alert-error sm:col-span-2">
            {formError}
          </div>
        )}

        <div>
          <label className="label">Nhà cung cấp</label>
          <Controller
            name="vendorId"
            control={control}
            render={({ field }) => (
              <SearchableSelect
                ariaLabel="Nhà cung cấp"
                placeholder="Tìm tên hoặc MST nhà cung cấp..."
                emptyOptionLabel="-- Chọn NCC --"
                options={vendorOptions}
                value={field.value ?? ''}
                onChange={field.onChange}
              />
            )}
          />
        </div>

        <div>
          <label htmlFor="pkg-name" className="label">
            Tên gói dịch vụ
          </label>
          <input
            id="pkg-name"
            required
            placeholder="VD: Hosting 5GB"
            {...register('packageName')}
            className="field"
          />
        </div>

        <div>
          <label htmlFor="pkg-cost" className="label">
            Giá vốn (VND)
          </label>
          <input
            id="pkg-cost"
            type="number"
            min={0}
            required
            {...register('costPrice', { valueAsNumber: true })}
            className="field tabular-nums"
          />
        </div>

        <div>
          <label htmlFor="pkg-selling" className="label">
            Giá bán (VND)
          </label>
          <input
            id="pkg-selling"
            type="number"
            min={0}
            required
            {...register('sellingPrice', { valueAsNumber: true })}
            className="field tabular-nums"
          />
        </div>

        <div>
          <label htmlFor="pkg-vat" className="label">
            Thuế VAT (%)
          </label>
          <input
            id="pkg-vat"
            type="number"
            min={0}
            max={100}
            required
            {...register('vatRate', { valueAsNumber: true })}
            className="field tabular-nums"
          />
        </div>

        <div>
          <label htmlFor="pkg-period" className="label">
            Chu kỳ tính phí
          </label>
          <select id="pkg-period" {...register('unitPeriod')} className="field">
            <option value="YEAR">Theo năm</option>
            <option value="MONTH">Theo tháng</option>
          </select>
        </div>

        <div className="flex justify-end gap-2 pt-2 sm:col-span-2">
          <button type="button" onClick={onClose} className="gap-1.5 btn btn-ghost text-sm">
            <IconX className="size-4 shrink-0" aria-hidden />
            <span>Hủy</span>
          </button>
          <button type="submit" disabled={loading} className="btn btn-primary text-sm">
            {loading ? 'Đang lưu...' : isEditing ? 'Lưu cập nhật gói' : 'Thêm gói vào dịch vụ'}
          </button>
        </div>
      </form>
    </FormModal>
  )
}

export function ServicePackageModal({ service, initialPackageId = null, onClose }: Props) {
  if (!service) return null
  return (
    <ServicePackageModalContent
      key={`${service._id}-${initialPackageId ?? 'new'}`}
      service={service}
      initialPackageId={initialPackageId}
      onClose={onClose}
    />
  )
}