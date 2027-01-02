import { Plus as IconPlus } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useServiceStore } from '../../stores/useServiceStore'
import { serviceSchema } from '../../schemas/forms'
import type { z } from 'zod'

type ServiceFormValues = z.infer<typeof serviceSchema>

interface ServiceFormProps {
  /** Dùng bên trong FormModal: bỏ khung surface và tiêu đề lặp lại */
  embedded?: boolean
  onSuccess?: () => void
}

export function ServiceForm({ embedded = false, onSuccess }: ServiceFormProps) {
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
    if (!useServiceStore.getState().error) {
      reset()
      onSuccess?.()
    }
  }

  return (
    <form
      onSubmit={handleSubmit(submitService)}
      className={embedded ? 'grid grid-cols-1 gap-3' : 'surface grid grid-cols-1 gap-3 p-4'}
    >
      {!embedded && <h2 className="text-sm font-semibold text-fg">Thêm loại dịch vụ</h2>}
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
      <button type="submit" disabled={loading} className="gap-1.5 btn btn-soft w-full py-2 text-sm">
        <IconPlus className="size-4 shrink-0" aria-hidden />
        <span>{loading ? 'Đang lưu...' : 'Tạo loại dịch vụ'}</span>
      </button>
    </form>
  )
}
