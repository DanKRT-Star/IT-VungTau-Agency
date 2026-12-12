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
        <label className="grid gap-1 text-xs font-medium text-mist-300">
          Hạn bàn giao
          <input
            type="date"
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="field h-10 text-sm"
          />
        </label>

        <div className="flex items-center justify-between gap-2 border-t border-ink-700 pt-4">
          <div>
            {currentDeadline && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submit(null)}
                className="btn btn-danger text-xs"
              >
                Xóa hạn
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="btn btn-ghost text-xs">
              Hủy
            </button>
            <button
              type="submit"
              disabled={!value || submitting}
              className="btn btn-primary px-5 text-xs"
            >
              {submitting ? 'Đang lưu...' : 'Lưu'}
            </button>
          </div>
        </div>
      </form>
    </FormModal>
  )
}