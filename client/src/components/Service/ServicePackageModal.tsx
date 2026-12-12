import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useServiceStore } from '../../stores/useServiceStore'
import { useVendorStore } from '../../stores/useVendorStore'
import type { ServiceCatalog, ServicePackage } from '../../types/service'
import { packageSchema } from '../../schemas/forms'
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

  const { register, handleSubmit, reset } = useForm<PackageFormValues>({
    resolver: zodResolver(packageSchema),
    defaultValues: editingPackage
      ? packageToForm(editingPackage, defaultVendorId)
      : getEmptyForm(defaultVendorId),
  })

  const submitPackage = async (pkgForm: PackageFormValues) => {
    setFormError('')

    const vendorId = pkgForm.vendorId || defaultVendorId
    if (!vendorId) {
      setFormError('Vui lòng chọn nhà cung cấp.')
      return
    }
    if (pkgForm.sellingPrice < pkgForm.costPrice) {
      const ok = window.confirm('Giá bán đang thấp hơn giá vốn (bán lỗ). Vẫn lưu?')
      if (!ok) return
    }

    const payload = { ...pkgForm, vendorId }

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
      // Giữ modal mở để thêm nhiều gói liên tiếp, chỉ xóa phần riêng của từng gói
      reset({ ...pkgForm, packageName: '', costPrice: 0, sellingPrice: 0 })
    }
  }

  return (
    <div className="modal-backdrop fixed inset-0 z-20 flex items-center justify-center bg-ink-950/70 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="service-package-title"
        className="modal-panel w-full max-w-xl space-y-4 rounded-2xl border border-ink-700 bg-ink-800 p-5 shadow-2xl shadow-black/40"
      >
        <div className="flex items-center justify-between gap-3 border-b border-ink-700 pb-3">
          <h3 id="service-package-title" className="font-semibold text-mist-100">
            {isEditing ? 'Sửa gói dịch vụ' : 'Thêm gói dịch vụ'}: {service.name}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 text-sm text-mist-400 transition-colors hover:text-mist-100"
          >
            Đóng
          </button>
        </div>

        <form onSubmit={handleSubmit(submitPackage)} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {formError && (
              <div
                role="alert"
                className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300 sm:col-span-2"
              >
                {formError}
              </div>
          )}
          <div>
            <label htmlFor="pkg-vendor" className="label">
              Nhà cung cấp
            </label>
            <select
              id="pkg-vendor"
              required
              {...register('vendorId')}
              className="field"
            >
              <option value="">-- Chọn NCC --</option>
              {vendors.map((v) => (
                <option key={v._id} value={v._id}>
                  {v.name}
                </option>
              ))}
            </select>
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
            <select
              id="pkg-period"
              {...register('unitPeriod')}
              className="field"
            >
              <option value="YEAR">Theo năm</option>
              <option value="MONTH">Theo tháng</option>
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2 sm:col-span-2">
            <button type="button" onClick={onClose} className="btn btn-ghost text-sm">
              Hủy
            </button>
            <button type="submit" disabled={loading} className="btn btn-primary text-sm">
              {loading
                ? 'Đang lưu...'
                : isEditing
                  ? 'Lưu cập nhật gói'
                  : 'Thêm gói vào dịch vụ'}
            </button>
          </div>
        </form>
      </div>
    </div>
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