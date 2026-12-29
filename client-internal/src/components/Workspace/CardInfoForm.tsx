import { Save as IconSave } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { RichTextEditor } from '../ui/RichTextEditor'
import { useCardStore } from '../../stores/useCardStore'
import type { BoardCardItem, ProjectMemberOption } from '../../types/card'

interface CardInfoFormProps {
  projectId: string
  card: BoardCardItem
  projectMembers: ProjectMemberOption[]
  canManageCard: boolean
  submitting: boolean
}

const toDateInputValue = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toISOString().slice(0, 10)
}

export function CardInfoForm({
  projectId,
  card,
  projectMembers,
  canManageCard,
  submitting,
}: CardInfoFormProps) {
  const { updateCard } = useCardStore()

  const [title, setTitle] = useState(card.title)
  const [description, setDescription] = useState(card.description || '')
  const [deadline, setDeadline] = useState(toDateInputValue(card.deadline))
  const [selectedAssigneeIds, setSelectedAssigneeIds] = useState<string[]>(
    card.assignees.map((u) => u._id)
  )

  const toggleMemberSelection = (userId: string) => {
    if (!canManageCard) return
    setSelectedAssigneeIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    )
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!canManageCard || !title.trim()) return
    await updateCard(projectId, card._id, {
      title: title.trim(),
      description,
      deadline: deadline ? new Date(deadline).toISOString() : null,
      assignees: selectedAssigneeIds,
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5">
      <label className="grid gap-1 text-xs font-medium text-fg-soft">
        Tên thẻ
        <input
          value={title}
          maxLength={200}
          disabled={!canManageCard}
          onChange={(e) => setTitle(e.target.value)}
          className="field h-10 text-sm disabled:opacity-75"
        />
      </label>

      <div className="grid gap-1 text-xs font-medium text-fg-soft">
        <span>Mô tả (User Story)</span>
        <RichTextEditor
          value={description}
          onChange={setDescription}
          editable={canManageCard}
          minHeight="12rem"
          placeholder="Viết user story chi tiết, luồng xử lý, tiêu chí nghiệm thu..."
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-xs font-medium text-fg-soft">
          Deadline
          <input
            type="date"
            value={deadline}
            disabled={!canManageCard}
            onChange={(e) => setDeadline(e.target.value)}
            className="field h-10 text-xs disabled:opacity-75"
          />
        </label>

        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-fg-soft">
            Thành viên trong thẻ ({selectedAssigneeIds.length})
          </span>
          <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-line bg-subtle/60 p-2">
            {projectMembers.length === 0 ? (
              <span className="text-xs text-fg-muted">Chưa có thành viên dự án</span>
            ) : (
              projectMembers.map((member) => {
                const checked = selectedAssigneeIds.includes(member.userId)
                return (
                  <button
                    key={member.userId}
                    type="button"
                    disabled={!canManageCard}
                    onClick={() => toggleMemberSelection(member.userId)}
                    className={`rounded-lg px-2 py-1 text-xs transition ${
                      checked
                        ? 'bg-success/20 font-medium text-success ring-1 ring-success/50'
                        : 'bg-surface text-fg-soft hover:bg-hover'
                    } disabled:cursor-default`}
                  >
                    {member.displayName || member.username}
                  </button>
                )
              })
            )}
          </div>
        </div>
      </div>

      {canManageCard && (
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting || !title.trim()}
            className="gap-1.5 btn btn-primary text-xs" title={'Lưu thông tin thẻ'}>
            <IconSave className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">Lưu thông tin thẻ</span>
          </button>
        </div>
      )}
    </form>
  )
}