import { Plus as IconPlus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useCardStore } from '../../stores/useCardStore'
import type { BoardCardItem, ProjectMemberOption } from '../../types/card'

interface CardTaskSectionProps {
  projectId: string
  card: BoardCardItem
  projectMembers: ProjectMemberOption[]
  currentUserId?: string
  canManageCard: boolean
  canCreateTask: boolean
  isAssignedToCard: boolean
  submitting: boolean
}

export function CardTaskSection({
  projectId,
  card,
  projectMembers,
  currentUserId,
  canManageCard,
  canCreateTask,
  isAssignedToCard,
  submitting,
}: CardTaskSectionProps) {
  const { addTask, toggleTaskDone, removeTask } = useCardStore()

  const [newTaskTitle, setNewTaskTitle] = useState('')
  const [newTaskAssigneeId, setNewTaskAssigneeId] = useState<string>('')

  const { total, completed, percentage } = card.progress

  const handleAddTask = async (e: FormEvent) => {
    e.preventDefault()
    if (!canCreateTask || !newTaskTitle.trim()) return
    const ok = await addTask(projectId, card._id, {
      title: newTaskTitle.trim(),
      assigneeId: canManageCard && newTaskAssigneeId ? newTaskAssigneeId : null,
    })
    if (ok) {
      setNewTaskTitle('')
      setNewTaskAssigneeId('')
    }
  }

  return (
    <div className="space-y-3 border-t border-line pt-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-fg">
          Danh sách task ({completed}/{total})
        </h3>
        <span className="text-xs font-semibold text-success">{percentage}%</span>
      </div>

      <div className="h-2 w-full overflow-hidden rounded-full bg-hover">
        <div
          className="h-full rounded-full bg-success transition-all duration-200"
          style={{ width: `${percentage}%` }}
        />
      </div>

      {card.tasks.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line p-3 text-xs text-fg-muted">
          Thẻ chưa có task nào.
        </p>
      ) : (
        <ul className="space-y-2">
          {card.tasks.map((task) => {
            const canToggleThisTask =
              canManageCard ||
              isAssignedToCard ||
              (!!currentUserId && task.assignee?._id === currentUserId)

            return (
              <li
                key={task._id}
                className="flex items-center justify-between gap-3 rounded-xl border border-line/80 bg-subtle/60 px-3 py-2"
              >
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={task.isDone}
                    disabled={!canToggleThisTask || submitting}
                    onChange={(e) =>
                      void toggleTaskDone(projectId, card._id, task._id, e.target.checked)
                    }
                    className="h-4 w-4 accent-success"
                  />
                  <span
                    className={`truncate text-xs ${
                      task.isDone ? 'text-fg-muted line-through' : 'text-fg'
                    }`}
                  >
                    {task.title}
                  </span>
                </label>

                <div className="flex shrink-0 items-center gap-2 text-[11px] text-fg-muted">
                  {task.assignee && (
                    <span className="rounded bg-surface px-2 py-0.5 text-fg-soft">
                      {task.assignee.displayName || task.assignee.username}
                    </span>
                  )}
                  {(canManageCard ||
                    (!!currentUserId && task.createdBy?._id === currentUserId)) && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void removeTask(projectId, card._id, task._id)}
                      className="text-danger hover:underline"
                    >
                      Xóa
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {canCreateTask && (
        <form onSubmit={handleAddTask} className="flex flex-wrap gap-2 pt-1">
          <input
            value={newTaskTitle}
            maxLength={200}
            onChange={(e) => setNewTaskTitle(e.target.value)}
            placeholder={
              canManageCard
                ? 'Tên task mới...'
                : 'Tên task mới (tự động gán cho bạn)...'
            }
            className="field h-9 min-w-44 flex-1 text-xs"
          />
          {canManageCard && (
            <select
              value={newTaskAssigneeId}
              onChange={(e) => setNewTaskAssigneeId(e.target.value)}
              className="field h-9 text-xs"
              aria-label="Gán task cho thành viên"
            >
              <option value="">Chưa gán ai</option>
              {projectMembers.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.displayName || m.username}
                </option>
              ))}
            </select>
          )}
          <button
            type="submit"
            disabled={submitting || !newTaskTitle.trim()}
            className="gap-1.5 btn btn-soft h-9 px-3 text-xs" title={'+ Thêm task'}>
            <IconPlus className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">+ Thêm task</span>
          </button>
        </form>
      )}
    </div>
  )
}