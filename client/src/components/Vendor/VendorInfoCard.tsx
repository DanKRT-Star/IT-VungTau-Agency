import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { vendorEditSchema } from '../../schemas/forms'
import type { Supporter, Vendor } from '../../types/vendor'

type VendorEditValues = z.infer<typeof vendorEditSchema>

interface Props {
  vendor: Vendor
  supporters: Supporter[]
  supporterName: string
  isEditing: boolean
  loading: boolean
  onStartEdit?: () => void
  onCancelEdit: () => void
  onSave: (values: VendorEditValues) => Promise<void>
}

export function VendorInfoCard({
  vendor,
  supporters,
  supporterName,
  isEditing,
  loading,
  onStartEdit,
  onCancelEdit,
  onSave,
}: Props) {
  const { register, handleSubmit, reset } = useForm<VendorEditValues>({
    resolver: zodResolver(vendorEditSchema),
    defaultValues: { name: '', taxCode: '', address: '', supporterId: '' },
  })

  useEffect(() => {
    if (!isEditing) return
    const currentSupporterId =
      typeof vendor.supporterId === 'object' && vendor.supporterId !== null
        ? vendor.supporterId._id
        : vendor.supporterId || ''

    reset({
      name: vendor.name || '',
      taxCode: vendor.taxCode || '',
      address: vendor.address || '',
      supporterId: currentSupporterId,
    })
  }, [isEditing, vendor, reset])

  return (
    <div className="surface p-6">
      {!isEditing ? (
        <>
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-rev/10 text-xl font-semibold text-rev ring-1 ring-rev/25">
                {vendor.name.charAt(0).toUpperCase()}
              </div>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-mist-100">
                  {vendor.name}
                </h1>
                <p className="mt-0.5 text-sm text-mist-400">
                  Mã số thuế:{' '}
                  <span className="font-medium text-mist-300 tabular-nums">
                    {vendor.taxCode || '-'}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {onStartEdit && (
                <button type="button" onClick={onStartEdit} className="btn btn-warning">
                  Chỉnh sửa thông tin
                </button>
              )}
              <div className="flex items-center gap-2 rounded-xl border border-ink-700 bg-ink-900/60 px-4 py-2.5 text-sm text-mist-300">
                <span>Người hỗ trợ phụ trách:</span>
                <span className="font-semibold text-mist-100">{supporterName}</span>
              </div>
            </div>
          </div>

          {vendor.address && (
            <div className="mt-5 border-t border-ink-700 pt-4 text-sm">
              <span className="text-mist-400">Địa chỉ: </span>
              <span className="text-mist-100">{vendor.address}</span>
            </div>
          )}
        </>
      ) : (
        <form onSubmit={handleSubmit(onSave)} className="space-y-4">
          <div className="flex items-center justify-between border-b border-ink-700 pb-3">
            <h2 className="text-base font-semibold text-mist-100">
              Chỉnh Sửa Thông Tin Nhà Cung Cấp
            </h2>
            <button
              type="button"
              onClick={onCancelEdit}
              className="text-xs font-medium text-mist-400 transition-colors hover:text-mist-100"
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
              <label className="label">Người hỗ trợ phụ trách</label>
              <select {...register('supporterId')} className="field">
                <option value="">-- Chưa phân công --</option>
                {supporters.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="label">Địa chỉ</label>
              <input {...register('address')} className="field" />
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
      )}
    </div>
  )
}