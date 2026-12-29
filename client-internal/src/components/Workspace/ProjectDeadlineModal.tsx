import { Save as IconSave, Trash2 as IconTrash2, X as IconX } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { FormModal } from '../ui/FormModal'

interface Props {
  projectName: string
  // ISO hoặc null nếu chưa đặt
  currentDeadline: string | null
  onSubmit: (deadline: string | null) => Promise<boolean>
  onClose: () => void
}

export function ProjectDeadlineModal({ projectName, currentDeadline, onSubmit, onClose }: Props) {
  const [value, setValue] = useState(currentDeadline ? currentDeadline.slice(0, 10) : '')
  const [submitting, setSubmitting] = useState(false)

  const submit = async (deadline: string | null) => {
    setSubmitting(true)
    const ok = await onSubmit(deadline)
    setSubmitting(false)
    if (ok) onClose()
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!value || submitting) return
    void submit(value)
  }

  return (
    <FormModal
      title="Hạn bàn giao dự án"
      description={`Ngày dự kiến bàn giao dự án "${projectName}". Dùng để tính KPI bàn giao đúng hạn của PM.`}
      maxWidth="max-w-md"
      closeOnBackdrop={false}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="grid gap-1 text-xs font-medium text-fg-soft">
          Hạn bàn giao
          <input
            type="date"
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="field h-10 text-sm"
          />
        </label>

        <div className="flex items-center justify-between gap-2 border-t border-line pt-4">
          <div>
            {currentDeadline && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submit(null)}
                className="gap-1.5 btn btn-danger text-xs" title={'Xóa hạn'}>
                <IconTrash2 className="size-4 shrink-0" aria-hidden />
                <span className="max-sm:sr-only">Xóa hạn</span>
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="gap-1.5 btn btn-ghost text-xs">
              <IconX className="size-4 shrink-0" aria-hidden />
              <span>Hủy</span>
            </button>
            <button
              type="submit"
              disabled={!value || submitting}
              className="gap-1.5 btn btn-primary px-5 text-xs" title={submitting ? 'Đang lưu...' : 'Lưu'}>
              <IconSave className="size-4 shrink-0" aria-hidden />
              <span className="max-sm:sr-only">{submitting ? 'Đang lưu...' : 'Lưu'}</span>
            </button>
          </div>
        </div>
      </form>
    </FormModal>
  )
}