import { useEffect, useMemo } from 'react'
import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useVendorStore } from '../../stores/useVendorStore'
import { vendorSchema } from '../../schemas/forms'
import { FormModal } from '../ui/FormModal'
import { SearchableSelect } from '../ui/SearchAbleSelect'
import type { z } from 'zod'

type VendorFormValues = z.infer<typeof vendorSchema>

interface Props {
  onClose: () => void
}

export function VendorCreateModal({ onClose }: Props) {
  const { supporters, fetchSupporters, createVendor, loading, error } = useVendorStore()

  useEffect(() => {
    if (supporters.length === 0) void fetchSupporters()
  }, [supporters.length, fetchSupporters])
  const { register, control, handleSubmit } = useForm<VendorFormValues>({
    resolver: zodResolver(vendorSchema),
    defaultValues: {
      name: '',
      taxCode: '',
      address: '',
      supporterId: '',
    },
  })

  const supporterOptions = useMemo(
    () =>
      supporters.map((s) => ({
        value: s._id,
        label: s.fullName,
        subLabel: s.phone,
      })),
    [supporters]
  )

  const submitVendor = async (form: VendorFormValues) => {
    await createVendor({
      ...form,
      supporterId: form.supporterId || null,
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
        </div>

        <div>
          <label className="label">Người hỗ trợ phụ trách</label>
          <Controller
            name="supporterId"
            control={control}
            render={({ field }) => (
              <SearchableSelect
                ariaLabel="Người hỗ trợ"
                placeholder="Nhập tên hoặc SĐT người hỗ trợ..."
                emptyOptionLabel="-- Chọn Người hỗ trợ --"
                options={supporterOptions}
                value={field.value ?? ''}
                onChange={field.onChange}
              />
            )}
          />
        </div>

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
          <button type="button" onClick={onClose} className="btn btn-ghost text-sm">
            Hủy
          </button>
          <button type="submit" disabled={loading} className="btn btn-primary text-sm">
            {loading ? 'Đang lưu...' : 'Thêm nhà cung cấp'}
          </button>
        </div>
      </form>
    </FormModal>
  )
}