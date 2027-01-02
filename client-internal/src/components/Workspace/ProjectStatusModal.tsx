import { Save as IconSave, X as IconX } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { FormModal } from '../ui/FormModal'
import {
  PROJECT_STATUS_LABEL,
  PROJECT_STATUS_REASON_REQUIRED,
  PROJECT_STATUS_STYLE,
  PROJECT_STATUS_TRANSITIONS,
} from '../../utils/workspace'
import type { Project } from '../../types/project'

type Status = Project['status']

interface Props {
  projectName: string
  currentStatus: Status
  /** Có quyền project.reopen (mở lại dự án đã hoàn thành / hủy) */
  canReopen: boolean
  onSubmit: (status: Status, reason: string) => Promise<boolean>
  onClose: () => void
}

export function ProjectStatusModal({
  projectName,
  currentStatus,
  canReopen,
  onSubmit,
  onClose,
}: Props) {
  // Dự án đã hoàn thành / đã hủy: chỉ người có quyền mở lại dự án mới được mở lại
  const isReopen = currentStatus === 'COMPLETED' || currentStatus === 'CANCELLED'
  const options = isReopen && !canReopen ? [] : PROJECT_STATUS_TRANSITIONS[currentStatus]

  const [next, setNext] = useState<Status | null>(options[0] ?? null)
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const reasonRequired = !!next && (isReopen || PROJECT_STATUS_REASON_REQUIRED.includes(next))
  const canSubmit = !!next && !submitting && (!reasonRequired || reason.trim().length > 0)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!next || !canSubmit) return
    setSubmitting(true)
    const ok = await onSubmit(next, reason.trim())
    setSubmitting(false)
    if (ok) onClose()
  }

  return (
    <FormModal
      title="Đổi trạng thái dự án"
      description={`Dự án "${projectName}" đang ở trạng thái "${PROJECT_STATUS_LABEL[currentStatus]}".`}
      maxWidth="max-w-lg"
      closeOnBackdrop={false}
      onClose={onClose}
    >
      {options.length === 0 ? (
        <div className="space-y-4">
          <p className="text-sm text-fg-soft">
            Dự án đã hoàn thành hoặc đã hủy, chỉ quản trị viên mới được mở lại.
          </p>
          <div className="flex justify-end">
            <button type="button" onClick={onClose} className="gap-1.5 btn btn-ghost text-xs">
              <IconX className="size-4 shrink-0" aria-hidden />
              <span>Đóng</span>
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="mb-1 text-xs font-medium text-fg-soft">Chuyển sang</legend>
            <div className="flex flex-wrap gap-2">
              {options.map((status) => (
                <button
                  key={status}
                  type="button"
                  aria-pressed={next === status}
                  onClick={() => setNext(status)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    PROJECT_STATUS_STYLE[status]
                  } ${next === status ? 'ring-2 ring-success/70' : 'opacity-70 hover:opacity-100'}`}
                >
                  {isReopen ? 'Mở lại: ' : ''}
                  {PROJECT_STATUS_LABEL[status]}
                </button>
              ))}
            </div>
          </fieldset>

          <label className="grid gap-1 text-xs font-medium text-fg-soft">
            Lý do {reasonRequired ? '*' : '(tùy chọn)'}
            <textarea
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ví dụ: khách yêu cầu dừng, chờ tài liệu từ khách..."
              className="field resize-y py-2.5 text-sm"
            />
          </label>

          <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
            <button type="button" onClick={onClose} className="gap-1.5 btn btn-ghost text-xs">
              <IconX className="size-4 shrink-0" aria-hidden />
              <span>Hủy</span>
            </button>
            <button type="submit" disabled={!canSubmit} className="gap-1.5 btn btn-primary px-5 text-xs" title={submitting ? 'Đang lưu...' : 'Xác nhận'}>
              <IconSave className="size-4 shrink-0" aria-hidden />
              <span className="max-sm:sr-only">{submitting ? 'Đang lưu...' : 'Xác nhận'}</span>
            </button>
          </div>
        </form>
      )}
    </FormModal>
  )
}