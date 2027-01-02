import { Plus as IconPlus, Save as IconSave, Send as IconSend, Trash2 as IconTrash2, X as IconX } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { RichTextEditor } from '../ui/RichTextEditor'
import { FormModal } from '../ui/FormModal' // Chỉnh lại đường dẫn import cho khớp project
import { useCardStore } from '../../stores/useCardStore'
import { isCompletedInPastVnMonth } from '../../utils/workspace'
import type {
  BoardCardItem,
  CardCommentItem,
  ProjectBoardRole,
  ProjectMemberOption,
} from '../../types/card'

interface Props {
  workspaceId: string
  card: BoardCardItem
  comments: CardCommentItem[]
  loadingDetail: boolean
  submitting: boolean
  readOnly?: boolean
  isViewer?: boolean
  currentUserId?: string
  projectRole: ProjectBoardRole
  projectMembers: ProjectMemberOption[]
  onClose: () => void
}

const toDateInputValue = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toISOString().slice(0, 10)
}

const ROLE_BADGE: Record<ProjectBoardRole, string> = {
  ADMIN: 'bg-special/15 text-special',
  LEAD: 'bg-primary/15 text-primary',
  MEMBER: 'bg-success/15 text-success',
}

const normalizeIds = (ids: string[]) => [...ids].sort().join(',')

const makeCardFormSnapshot = (card: BoardCardItem) => ({
  title: card.title,
  description: card.description || '',
  deadline: toDateInputValue(card.deadline),
  estimate: card.estimate != null ? String(card.estimate) : '',
  assignees: card.assignees.map((u) => u._id),
})

const getCardSignature = (card: BoardCardItem) => {
  const snap = makeCardFormSnapshot(card)
  return JSON.stringify([
    snap.title,
    snap.description,
    snap.deadline,
    snap.estimate,
    normalizeIds(snap.assignees),
    card.completedAt || '',
    Boolean(card.hasPreviousCompletion),
  ])
}

export function CardDetailModal({
  workspaceId,
  card,
  comments,
  loadingDetail,
  submitting,
  readOnly = false,
  isViewer = false,
  currentUserId,
  projectRole,
  projectMembers,
  onClose,
}: Props) {
  const {
    updateCard,
    deleteCard,
    addTask,
    toggleTaskDone,
    removeTask,
    addComment,
  } = useCardStore()

  const canManageCard = !readOnly && !isViewer && (projectRole === 'ADMIN' || projectRole === 'LEAD')
  const isAssignedToCard = !!currentUserId && card.assignees.some((u) => u._id === currentUserId)
  const canCreateTask = !readOnly && !isViewer && (canManageCard || isAssignedToCard)
  const canComment = !isViewer && (projectRole === 'ADMIN' || projectRole === 'LEAD' || isAssignedToCard)
  // Task chỉ gán được cho người đã có trong thẻ (không phải mọi thành viên dự án)
  const taskAssigneeOptions = projectMembers.filter((m) =>
    card.assignees.some((u) => u._id === m.userId)
  )

  // Thẻ đã hoàn thành hoặc từng hoàn thành trước đó: chỉ quản trị viên được đổi deadline và ước lượng
  const planLocked =
    (Boolean(card.completedAt) || Boolean(card.hasPreviousCompletion)) && projectRole !== 'ADMIN'

  const initialForm = makeCardFormSnapshot(card)
  const [title, setTitle] = useState(initialForm.title)
  const [description, setDescription] = useState(initialForm.description)
  const [deadline, setDeadline] = useState(initialForm.deadline)
  const [estimate, setEstimate] = useState(initialForm.estimate)
  const [selectedAssigneeIds, setSelectedAssigneeIds] = useState<string[]>(initialForm.assignees)
  const [baseForm, setBaseForm] = useState(initialForm)
  const [prevCardSig, setPrevCardSig] = useState(() => getCardSignature(card))
  const [cardChangedExternally, setCardChangedExternally] = useState(false)

  const currentCardSig = getCardSignature(card)
  if (currentCardSig !== prevCardSig) {
    const incoming = makeCardFormSnapshot(card)
    const isDirty =
      title !== baseForm.title ||
      description !== baseForm.description ||
      deadline !== baseForm.deadline ||
      estimate !== baseForm.estimate ||
      normalizeIds(selectedAssigneeIds) !== normalizeIds(baseForm.assignees)
    const matchesIncoming =
      title === incoming.title &&
      description === incoming.description &&
      deadline === incoming.deadline &&
      estimate === incoming.estimate &&
      normalizeIds(selectedAssigneeIds) === normalizeIds(incoming.assignees)

    setPrevCardSig(currentCardSig)
    if (!isDirty || matchesIncoming) {
      setTitle(incoming.title)
      setDescription(incoming.description)
      setDeadline(incoming.deadline)
      setEstimate(incoming.estimate)
      setSelectedAssigneeIds(incoming.assignees)
      setBaseForm(incoming)
      setCardChangedExternally(false)
    } else {
      setCardChangedExternally(true)
    }
  }

  const syncFormFromCard = () => {
    const incoming = makeCardFormSnapshot(card)
    setTitle(incoming.title)
    setDescription(incoming.description)
    setDeadline(incoming.deadline)
    setEstimate(incoming.estimate)
    setSelectedAssigneeIds(incoming.assignees)
    setBaseForm(incoming)
    setPrevCardSig(getCardSignature(card))
    setCardChangedExternally(false)
  }

  const [newTaskTitle, setNewTaskTitle] = useState('')
  const [newTaskAssigneeId, setNewTaskAssigneeId] = useState<string>('')
  const [commentText, setCommentText] = useState('')

  const toggleMemberSelection = (userId: string) => {
    if (!canManageCard) return
    setSelectedAssigneeIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    )
  }

  const handleSaveCardInfo = async (e: FormEvent) => {
    e.preventDefault()
    if (!canManageCard || !title.trim()) return
    const nextTitle = title.trim()
    const payload: {
      title?: string
      description?: string
      deadline?: string | null
      estimate?: number | null
      assignees?: string[]
    } = {}

    if (nextTitle !== card.title) payload.title = nextTitle
    if (description !== (card.description || '')) payload.description = description
    if (!planLocked) {
      if (deadline !== toDateInputValue(card.deadline)) {
        payload.deadline = deadline ? new Date(deadline).toISOString() : null
      }
      const nextEstimate = estimate.trim() === '' ? null : Number(estimate)
      if (nextEstimate !== (card.estimate ?? null)) {
        payload.estimate = nextEstimate
      }
    }
    const cardAssigneeIds = card.assignees.map((u) => u._id)
    if (normalizeIds(selectedAssigneeIds) !== normalizeIds(cardAssigneeIds)) {
      payload.assignees = selectedAssigneeIds
    }
    if (Object.keys(payload).length === 0) return

    const ok = await updateCard(workspaceId, card._id, payload)
    if (ok) {
      setCardChangedExternally(false)
    }
  }

  const handleDeleteCard = async () => {
    if (!canManageCard) return
    if (!window.confirm(`Xóa thẻ "${card.title}"?`)) return
    const ok = await deleteCard(workspaceId, card._id)
    if (ok) onClose()
  }

  const handleAddTask = async (e: FormEvent) => {
    e.preventDefault()
    if (!canCreateTask || !newTaskTitle.trim()) return
    const ok = await addTask(workspaceId, card._id, {
      title: newTaskTitle.trim(),
      assigneeId: canManageCard && newTaskAssigneeId ? newTaskAssigneeId : null,
    })
    if (ok) {
      setNewTaskTitle('')
      setNewTaskAssigneeId('')
    }
  }

  const handleSubmitComment = async (e: FormEvent) => {
    e.preventDefault()
    if (!canComment || !commentText.trim()) return
    const ok = await addComment(workspaceId, card._id, commentText.trim())
    if (ok) setCommentText('')
  }

  const { total, completed, percentage } = card.progress

  return (
    <FormModal
      title={card.title}
      description="Chi tiết thẻ công việc, danh sách task và trao đổi nhóm"
      maxWidth="max-w-5xl"
      closeOnBackdrop={!canManageCard}
      onClose={onClose}
    >
      <div className="space-y-4">
        {/* Thanh thao tác nhanh trên cùng */}
        <div className="flex items-center justify-end gap-2">
          {canManageCard && (
            <button
              type="button"
              onClick={handleDeleteCard}
              disabled={submitting}
              className="gap-1.5 btn btn-danger px-3 text-xs" title={'Xóa thẻ'}>
              <IconTrash2 className="size-4 shrink-0" aria-hidden />
              <span className="max-sm:sr-only">Xóa thẻ</span>
            </button>
          )}
          <button type="button" onClick={onClose} className="gap-1.5 btn btn-ghost px-3 text-xs">
            <IconX className="size-4 shrink-0" aria-hidden />
            <span>Đóng</span>
          </button>
        </div>

        {/* Thân modal 2 cột */}
        {cardChangedExternally && (
          <div
            role="status"
            className="alert-warning flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <span>Thẻ vừa được người khác cập nhật trong lúc bạn đang chỉnh sửa.</span>
            <button
              type="button"
              onClick={syncFormFromCard}
              className="btn btn-soft h-7 px-2.5 text-xs"
            >
              Tải lại nội dung mới
            </button>
          </div>
        )}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* CỘT TRÁI: Thông tin thẻ + Task + Thanh % */}
          <div className="space-y-5 lg:col-span-7">
            <form onSubmit={handleSaveCardInfo} className="space-y-3.5">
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
                <div className="grid gap-3">
                <label className="grid gap-1 text-xs font-medium text-fg-soft">
                  Deadline
                  <input
                    type="date"
                    value={deadline}
                    disabled={!canManageCard || planLocked}
                    onChange={(e) => setDeadline(e.target.value)}
                    className="field h-10 text-xs disabled:opacity-75"
                  />
                </label>

                <label className="grid gap-1 text-xs font-medium text-fg-soft">
                  Ước lượng (giờ)
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    step={0.5}
                    value={estimate}
                    disabled={!canManageCard || planLocked}
                    onChange={(e) => setEstimate(e.target.value)}
                    placeholder={canManageCard ? 'Ví dụ: 8' : '—'}
                    className="field h-10 text-xs disabled:opacity-75"
                  />
                </label>
              </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-fg-soft">
                    Thành viên trong thẻ ({selectedAssigneeIds.length})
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

            {/* Thanh tiến độ % & Danh sách Task */}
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
                      !readOnly &&
                      !isViewer &&
                      (canManageCard ||
                        isAssignedToCard ||
                        (!!currentUserId && task.assignee?._id === currentUserId))
                    // Bỏ tick: chỉ người được tính công, PM hoặc quản trị viên; task tháng trước chỉ Admin
                    const creditedId = task.assignee?._id ?? task.completedBy
                    const isTaskPastMonthLocked =
                      task.isDone &&
                      projectRole !== 'ADMIN' &&
                      isCompletedInPastVnMonth(task.completedAt)
                    const lockedDone =
                      isTaskPastMonthLocked ||
                      (task.isDone &&
                        !canManageCard &&
                        !!creditedId &&
                        creditedId !== currentUserId)
                    return (
                      <li
                        key={task._id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-line/80 bg-subtle/60 px-3 py-2"
                      >
                        <label
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5"
                          title={
                            isTaskPastMonthLocked
                              ? 'Task hoàn thành thuộc tháng trước, chỉ quản trị viên được bỏ hoàn thành'
                              : undefined
                          }
                        >
                          <input
                            type="checkbox"
                            checked={task.isDone}
                            disabled={!canToggleThisTask || lockedDone || submitting}
                            onChange={(e) =>
                              void toggleTaskDone(workspaceId, card._id, task._id, e.target.checked)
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
                          {!readOnly &&
                            !isViewer &&
                            (canManageCard ||
                              (isAssignedToCard &&
                                !!currentUserId &&
                                task.createdBy?._id === currentUserId)) && (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => void removeTask(workspaceId, card._id, task._id)}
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
                      disabled={taskAssigneeOptions.length === 0}
                      title={
                        taskAssigneeOptions.length === 0
                          ? 'Hãy thêm thành viên vào thẻ và lưu trước'
                          : undefined
                      }
                    >
                      <option value="">Chưa gán ai</option>
                      {taskAssigneeOptions.map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.displayName || m.username}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="submit"
                    disabled={submitting || !newTaskTitle.trim()}
                    className="gap-1.5 btn btn-soft h-9 px-3 text-xs" title={'Thêm task'}>
                    <IconPlus className="size-4 shrink-0" aria-hidden />
                    <span className="max-sm:sr-only">Thêm task</span>
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* CỘT PHẢI: Trao đổi / Comment trong thẻ */}
          <div className="flex max-h-[68vh] flex-col rounded-xl border border-line bg-subtle/50 p-4 lg:col-span-5">
            <h3 className="text-sm font-semibold text-fg">
              Trao đổi trong thẻ ({comments.length})
            </h3>
            <p className="mt-0.5 text-[11px] text-fg-muted">
              Dành cho thành viên trong thẻ, kĩ thuật phụ trách và Admin trao đổi.
            </p>

            <div className="scroll-dark mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1">
              {loadingDetail ? (
                <p className="text-xs text-fg-muted">Đang tải trao đổi...</p>
              ) : comments.length === 0 ? (
                <p className="rounded-xl border border-dashed border-line p-3 text-xs text-fg-muted">
                  Chưa có tin nhắn trao đổi nào.
                </p>
              ) : (
                comments.map((item) => (
                  <div
                    key={item._id}
                    className="rounded-xl border border-line/80 bg-surface/80 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-fg">
                          {item.author?.displayName || item.author?.username || 'Người dùng'}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            ROLE_BADGE[item.authorProjectRole]
                          }`}
                        >
                          {item.authorProjectRole}
                        </span>
                      </div>
                      <span className="text-[10px] text-fg-muted">
                        {new Date(item.createdAt).toLocaleString('vi-VN', {
                          hour: '2-digit',
                          minute: '2-digit',
                          day: '2-digit',
                          month: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-fg-soft">
                      {item.content}
                    </p>
                  </div>
                ))
              )}
            </div>

            {canComment ? (
              <form
                onSubmit={handleSubmitComment}
                className="mt-3 flex gap-2 border-t border-line pt-3"
              >
                <textarea
                  rows={2}
                  maxLength={5000}
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Nhập nội dung trao đổi..."
                  className="field min-h-14 flex-1 resize-none py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={submitting || !commentText.trim()}
                  className="gap-1.5 btn btn-primary self-end px-3.5 text-xs"
                >
                  <IconSend className="size-4 shrink-0" aria-hidden />
                  <span>Gửi</span>
                </button>
              </form>
            ) : (
              <p className="mt-3 rounded-xl bg-surface/70 p-2.5 text-[11px] text-fg-muted">
                Bạn cần được gán vào thẻ (hoặc là KT/Admin) để tham gia trao đổi.
              </p>
            )}
          </div>
        </div>
      </div>
    </FormModal>
  )
}