import { Plus as IconPlus, X as IconX } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { RichTextEditor } from '../ui/RichTextEditor'
import { FormModal } from '../ui/FormModal' // Chỉnh lại đường dẫn import nếu FormModal nằm ở thư mục khác
import type { BoardColumn } from '../../types/board'
import type { ProjectMemberOption } from '../../types/card'

interface Props {
  columns: BoardColumn[]
  defaultColumnId: string
  projectMembers: ProjectMemberOption[]
  // Admin / PM: chọn người làm và nhập ước lượng. Dev: thẻ tự gán cho chính mình
  canAssign?: boolean
  submitting: boolean
  onCreate: (payload: {
    columnId: string
    title: string
    description?: string
    deadline?: string | null
    estimate?: number | null
    assignees?: string[]
  }) => Promise<boolean>
  onClose: () => void
}

export function CreateCardModal({
  columns,
  defaultColumnId,
  projectMembers,
  canAssign = true,
  submitting,
  onCreate,
  onClose,
}: Props) {
  const [columnId, setColumnId] = useState(defaultColumnId)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [deadline, setDeadline] = useState('')
  const [estimate, setEstimate] = useState('')
  const [selectedAssigneeIds, setSelectedAssigneeIds] = useState<string[]>([])

  const toggleMember = (userId: string) => {
    setSelectedAssigneeIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    )
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const cleanTitle = title.trim()
    if (!cleanTitle || !columnId) return

    const ok = await onCreate({
      columnId,
      title: cleanTitle,
      description,
      deadline: deadline ? new Date(deadline).toISOString() : null,
      estimate: estimate.trim() === '' ? null : Number(estimate),
      assignees: selectedAssigneeIds,
    })
    if (ok) onClose()
  }

  return (
    <FormModal
      title="Tạo thẻ / User Story mới"
      description="Nhập tiêu đề, mô tả chi tiết, thời hạn và phân công thành viên thực hiện."
      maxWidth="max-w-3xl"
      closeOnBackdrop={false}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-xs font-medium text-fg-soft sm:col-span-2">
            Tên thẻ / User story *
            <input
              autoFocus
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ví dụ: Xây dựng luồng thanh toán VNPay..."
              className="field h-10 text-sm"
            />
          </label>

          <label className="grid gap-1 text-xs font-medium text-fg-soft">
            Cột khởi tạo
            <select
              value={columnId}
              onChange={(e) => setColumnId(e.target.value)}
              className="field h-10 text-xs"
            >
              {columns.map((col) => (
                <option key={col._id} value={col._id}>
                  {col.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid gap-1 text-xs font-medium text-fg-soft">
          <span>Mô tả chi tiết (User Story, Acceptance Criteria, ghi chú kỹ thuật...)</span>
          <RichTextEditor
            value={description}
            onChange={setDescription}
            minHeight="14rem"
            placeholder="Nhập đầy đủ nội dung user story, luồng nghiệp vụ, tiêu chí nghiệm thu..."
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="grid gap-3">
            <label className="grid gap-1 text-xs font-medium text-fg-soft">
            Deadline (tùy chọn)
            <input
              type="date"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              className="field h-10 text-xs"
            />
          </label>

            {canAssign && (
              <label className="grid gap-1 text-xs font-medium text-fg-soft">
              Ước lượng (giờ, tùy chọn)
              <input
                type="number"
                min={0}
                max={1000}
                step={0.5}
                value={estimate}
                onChange={(e) => setEstimate(e.target.value)}
                placeholder="Ví dụ: 8"
                className="field h-10 text-xs"
              />
            </label>
            )}
          </div>

          {canAssign ? (
            <div className="space-y-1.5">
            <span className="block text-xs font-medium text-fg-soft">
              Gán thành viên ({selectedAssigneeIds.length})
            </span>
            <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-line bg-subtle/60 p-2">
            {projectMembers.length === 0 ? (
                <span className="text-xs text-fg-muted">Chưa có thành viên workspace</span>
            ) : (
                projectMembers.map((member) => {
                const checked = selectedAssigneeIds.includes(member.userId)
                return (
                    <button
                    key={member.userId}
                    type="button"
                    onClick={() => toggleMember(member.userId)}
                    className={`rounded-lg px-2 py-1 text-xs transition ${
                        checked
                        ? 'bg-success/20 font-medium text-success ring-1 ring-success/50'
                        : 'bg-surface text-fg-soft hover:bg-hover'
                    }`}
                    >
                    {member.displayName || member.username}
                    </button>
                )
                })
            )}
            </div>
          </div>
          ) : (
            <p className="self-end rounded-xl bg-surface/60 p-3 text-xs text-fg-muted">
              Thẻ sẽ tự gán cho bạn. Kĩ thuật phụ trách có thể thêm người khác sau.
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
          <button type="button" onClick={onClose} className="gap-1.5 btn btn-ghost text-xs">
            <IconX className="size-4 shrink-0" aria-hidden />
            <span>Hủy</span>
          </button>
          <button
            type="submit"
            disabled={submitting || !title.trim()}
            className="gap-1.5 btn btn-primary px-5 text-xs" title={submitting ? 'Đang tạo...' : 'Tạo thẻ'}>
            <IconPlus className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">{submitting ? 'Đang tạo...' : 'Tạo thẻ'}</span>
          </button>
        </div>
      </form>
    </FormModal>
  )
}