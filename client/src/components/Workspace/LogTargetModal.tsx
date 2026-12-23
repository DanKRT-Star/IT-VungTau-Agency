import { Save as IconSave, X as IconX } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { FormModal } from '../ui/FormModal'
import type { CreateTargetLogPayload } from '../../types/target'

interface Props {
  title: string
  unitLabel: string
  periodKey: string
  submitting: boolean
  onSubmitLog: (payload: CreateTargetLogPayload) => Promise<boolean>
  onClose: () => void
}

export function LogTargetModal({
  title,
  unitLabel,
  periodKey,
  submitting,
  onSubmitLog,
  onClose,
}: Props) {
  const [quantity, setQuantity] = useState(1)
  const [proofUrl, setProofUrl] = useState('')
  const [note, setNote] = useState('')

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (quantity < 1) return
    const ok = await onSubmitLog({
      quantity,
      proofUrl: proofUrl.trim(),
      note: note.trim(),
      periodKey,
    })
    if (ok) onClose()
  }

  return (
    <FormModal
      title={`Nộp kết quả · ${title}`}
      description={`Kỳ tính chỉ tiêu: ${periodKey}`}
      maxWidth="max-w-lg"
      closeOnBackdrop={false}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="grid gap-1 text-xs font-medium text-fg-soft">
          Số lượng hoàn thành ({unitLabel}) *
          <input
            type="number"
            min={1}
            max={500}
            required
            value={quantity}
            onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
            className="field h-10 text-sm"
          />
        </label>

        <label className="grid gap-1 text-xs font-medium text-fg-soft">
          Link bài đăng / Video / Sản phẩm
          <input
            type="url"
            value={proofUrl}
            onChange={(e) => setProofUrl(e.target.value)}
            placeholder="https://..."
            className="field h-10 text-sm"
          />
        </label>

        <label className="grid gap-1 text-xs font-medium text-fg-soft">
          Ghi chú
          <textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ví dụ: Đã đăng bài tuần 2 trên Fanpage..."
            className="field resize-y py-2 text-xs"
          />
        </label>

        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <button type="button" onClick={onClose} className="gap-1.5 btn btn-ghost text-xs">
            <IconX className="size-4 shrink-0" aria-hidden />
            <span>Hủy</span>
          </button>
          <button type="submit" disabled={submitting} className="gap-1.5 btn btn-primary px-4 text-xs" title={submitting ? 'Đang lưu...' : 'Xác nhận nộp'}>
            <IconSave className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">{submitting ? 'Đang lưu...' : 'Xác nhận nộp'}</span>
          </button>
        </div>
      </form>
    </FormModal>
  )
}