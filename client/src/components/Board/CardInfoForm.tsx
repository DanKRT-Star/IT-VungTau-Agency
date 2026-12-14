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
  const [estimate, setEstimate] = useState(card.estimate == null ? '' : String(card.estimate))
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
      estimate: estimate.trim() === '' ? null : Number(estimate),
      assignees: selectedAssigneeIds,
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5">
      <label className="grid gap-1 text-xs font-medium text-mist-300">
        Tên thẻ
        <input
          value={title}
          maxLength={200}
          disabled={!canManageCard}
          onChange={(e) => setTitle(e.target.value)}
          className="field h-10 text-sm disabled:opacity-75"
        />
      </label>

      <div className="grid gap-1 text-xs font-medium text-mist-300">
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
        <label className="grid gap-1 text-xs font-medium text-mist-300">
          Deadline
          <input
            type="date"
            value={deadline}
            disabled={!canManageCard}
            onChange={(e) => setDeadline(e.target.value)}
            className="field h-10 text-xs disabled:opacity-75"
          />
        </label>

        <label className="grid gap-1 text-xs font-medium text-mist-300">
          Ước lượng (giờ)
          <input
            type="number"
            min={0}
            max={1000}
            step={0.5}
            value={estimate}
            disabled={!canManageCard}
            onChange={(e) => setEstimate(e.target.value)}
            placeholder="Chưa ước lượng"
            className="field h-10 text-xs disabled:opacity-75"
          />
        </label>

        <div className="space-y-1.5 sm:col-span-2">
          <span className="block text-xs font-medium text-mist-300">
            Thành viên trong thẻ ({selectedAssigneeIds.length})
          </span>
          <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-ink-700 bg-ink-900/60 p-2">
            {projectMembers.length === 0 ? (
              <span className="text-xs text-mist-400">Chưa có thành viên dự án</span>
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
                        ? 'bg-rev/20 font-medium text-rev ring-1 ring-rev/50'
                        : 'bg-ink-800 text-mist-300 hover:bg-ink-700'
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
            className="btn btn-primary text-xs"
          >
            Lưu thông tin thẻ
          </button>
        </div>
      )}
    </form>
  )
}