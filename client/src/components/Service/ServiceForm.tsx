import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useServiceStore } from '../../stores/useServiceStore'
import { serviceSchema } from '../../schemas/forms'
import type { z } from 'zod'

type ServiceFormValues = z.infer<typeof serviceSchema>

export function ServiceForm() {
  const { createService, loading } = useServiceStore()
  const { register, handleSubmit, reset } = useForm<ServiceFormValues>({
    resolver: zodResolver(serviceSchema),
    defaultValues: {
      name: '',
      code: '',
      description: '',
    },
  })

  const submitService = async (form: ServiceFormValues) => {
    await createService({
      ...form,
      packages: [],
    })
    if (!useServiceStore.getState().error) reset()
  }

  return (
    <form onSubmit={handleSubmit(submitService)} className="surface grid grid-cols-1 gap-3 p-4">
      <h2 className="text-sm font-semibold text-mist-100">Thêm loại dịch vụ</h2>
      <input
        required
        aria-label="Tên loại dịch vụ"
        placeholder="Tên loại dịch vụ (VD: Hosting)"
        {...register('name')}
        className="field"
      />
      <input
        required
        aria-label="Mã dịch vụ"
        placeholder="Mã dịch vụ (VD: HOSTING)"
        {...register('code')}
        className="field"
      />
      <input
        aria-label="Mô tả"
        placeholder="Mô tả"
        {...register('description')}
        className="field"
      />
      <button type="submit" disabled={loading} className="btn btn-soft w-full py-2 text-sm">
        {loading ? 'Đang lưu...' : 'Tạo loại dịch vụ'}
      </button>
    </form>
  )
}
