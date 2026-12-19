import { useEffect, useState, type FormEvent } from 'react'
import { useTargetStore } from '../../stores/useTargetStore'
import type {
  CreateTargetLogPayload,
  RecurringTargetItem,
  TargetAssigneeUser,
  TargetCategory,
  TargetLogItem,
} from '../../types/target'
import { FormModal } from '../ui/FormModal'
import { LogTargetModal } from './LogTarrgetModal'
import { Reveal } from '../Animation/Reveal'
import { isSafeHttpUrl } from '../../utils/url'

interface Props {
  canManage: boolean
  staffOptions: TargetAssigneeUser[]
  currentUserId?: string
}

const toDateInputValue = (iso?: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toISOString().slice(0, 10)
}

export function RecurringTargetsTab({ canManage, staffOptions, currentUserId }: Props) {
  const {
    frequency,
    periodKey,
    items,
    loading,
    submitting,
    error,
    fetchTargets,
    createTarget,
    updateTarget,
    addTargetLog,
    deleteTargetLog,
    archiveTarget,
  } = useTargetStore()

  const [showCreateModal, setShowCreateModal] = useState(false)
  const [editingTarget, setEditingTarget] = useState<RecurringTargetItem | null>(null)
  const [loggingTarget, setLoggingTarget] = useState<RecurringTargetItem | null>(null)
  const [viewingTargetId, setViewingTargetId] = useState<string | null>(null)

  // State form tạo mới
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<TargetCategory>('CONTENT')
  const [targetCount, setTargetCount] = useState(10)
  const [unitLabel, setUnitLabel] = useState('bài')
  const [selectedAssigneeIds, setSelectedAssigneeIds] = useState<string[]>([])
  const [endDate, setEndDate] = useState('')

  // State form chỉnh sửa
  const [editTitle, setEditTitle] = useState('')
  const [editCategory, setEditCategory] = useState<TargetCategory>('CONTENT')
  const [editTargetCount, setEditTargetCount] = useState(10)
  const [editUnitLabel, setEditUnitLabel] = useState('bài')
  const [editAssigneeIds, setEditAssigneeIds] = useState<string[]>([])
  const [editEndDate, setEditEndDate] = useState('')

  useEffect(() => {
    void fetchTargets(frequency)
  }, [frequency, fetchTargets])

  const viewingTarget = viewingTargetId
    ? items.find((item) => item._id === viewingTargetId) || null
    : null

  const toggleAssignee = (id: string) => {
    setSelectedAssigneeIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  const toggleEditAssignee = (id: string) => {
    setEditAssigneeIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  const openEditModal = (target: RecurringTargetItem) => {
    setEditingTarget(target)
    setEditTitle(target.title)
    setEditCategory(target.category)
    setEditTargetCount(target.targetCount)
    setEditUnitLabel(target.unitLabel)
    setEditAssigneeIds(target.assignees.map((u) => u._id))
    setEditEndDate(toDateInputValue(target.endDate))
  }

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim() || selectedAssigneeIds.length === 0) return
    const ok = await createTarget({
      title: title.trim(),
      category,
      frequency,
      targetCount,
      unitLabel: unitLabel.trim() || 'bài',
      assignees: selectedAssigneeIds,
      ...(endDate ? { endDate } : {}),
    })
    if (ok) {
      setTitle('')
      setSelectedAssigneeIds([])
      setEndDate('')
      setShowCreateModal(false)
    }
  }

  const handleUpdate = async (e: FormEvent) => {
    e.preventDefault()
    if (!editingTarget || !editTitle.trim() || editAssigneeIds.length === 0) return
    const ok = await updateTarget(editingTarget._id, {
      title: editTitle.trim(),
      category: editCategory,
      targetCount: editTargetCount,
      unitLabel: editUnitLabel.trim() || 'bài',
      assignees: editAssigneeIds,
      endDate: editEndDate || null,
    })
    if (ok) {
      setEditingTarget(null)
    }
  }

  const handleSubmitLog = async (payload: CreateTargetLogPayload) => {
    if (!loggingTarget) return false
    return addTargetLog(loggingTarget._id, payload)
  }

  const canDeleteLog = (log: TargetLogItem) => {
    if (canManage) return true
    if (!currentUserId || !log.submittedBy) return false
    return String(log.submittedBy._id) === String(currentUserId)
  }

  const handleDeleteLog = async (target: RecurringTargetItem, log: TargetLogItem) => {
    if (!canDeleteLog(log)) return
    if (
      !window.confirm(
        `Xóa lượt nộp (+${log.quantity} ${target.unitLabel}) của ${
          log.submittedBy?.displayName || log.submittedBy?.username || 'nhân sự'
        }?`
      )
    ) {
      return
    }
    await deleteTargetLog(target._id, log._id)
  }

  const handleArchive = async (target: RecurringTargetItem) => {
    if (!canManage) return
    if (!window.confirm(`Lưu trữ chỉ tiêu "${target.title}"?`)) return
    await archiveTarget(target._id)
  }

  const totalRequired = items.reduce((sum, item) => sum + item.targetCount, 0)
  const totalCompleted = items.reduce((sum, item) => sum + item.completedCount, 0)

  return (
    <div className="space-y-4">
      <Reveal>
        <div className="surface flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchTargets('WEEKLY')}
              className={`btn text-xs ${frequency === 'WEEKLY' ? 'btn-soft' : 'btn-ghost'}`}
            >
              Theo tuần
            </button>
            <button
              type="button"
              onClick={() => void fetchTargets('MONTHLY')}
              className={`btn text-xs ${frequency === 'MONTHLY' ? 'btn-primary' : 'btn-ghost'}`}
            >
              Theo tháng
            </button>
            {periodKey && (
              <span className="rounded-full bg-ink-700 px-3 py-1 text-xs font-medium text-mist-200">
                Kỳ: {periodKey}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs text-mist-300">
              Tổng tiến độ: <strong className="text-mist-100">{totalCompleted}</strong> /{' '}
              {totalRequired}
            </span>
            {canManage && (
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="btn btn-primary text-xs"
              >
                + Tạo chỉ tiêu
              </button>
            )}
          </div>
        </div>
      </Reveal>

      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="shimmer h-36 rounded-2xl" />
          <div className="shimmer h-36 rounded-2xl" />
        </div>
      ) : items.length === 0 ? (
        <div className="surface p-8 text-center text-sm text-mist-400">
          Chưa có chỉ tiêu {frequency === 'WEEKLY' ? 'tuần' : 'tháng'} nào được giao.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {items.map((item) => (
            <Reveal key={item._id}>
              <div className="surface flex flex-col justify-between gap-4 p-4">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="rounded bg-ink-700 px-2 py-0.5 text-[10px] font-semibold text-mist-300">
                        {item.category}
                      </span>
                      <h3 className="mt-1 text-sm font-semibold text-mist-100">{item.title}</h3>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        item.isCompleted
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {item.completedCount}/{item.targetCount} {item.unitLabel}
                    </span>
                  </div>

                  <div className="h-2 w-full overflow-hidden rounded-full bg-ink-700">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${item.percentage}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap gap-1 pt-1">
                    {item.assignees.map((u) => (
                      <span
                        key={u._id}
                        className="rounded-md bg-ink-900/80 px-2 py-0.5 text-[11px] text-mist-300"
                      >
                        {u.displayName || u.username}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-700/80 pt-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setViewingTargetId(item._id)}
                      className="btn btn-ghost text-xs"
                    >
                      Lịch sử nộp ({item.logs.length})
                    </button>
                    {canManage && (
                      <>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => openEditModal(item)}
                          className="btn btn-ghost text-xs"
                        >
                          Sửa
                        </button>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleArchive(item)}
                          className="btn btn-danger text-xs"
                        >
                          Lưu trữ
                        </button>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setLoggingTarget(item)}
                    className="btn btn-primary text-xs"
                  >
                    + Nộp kết quả
                  </button>
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      )}

      {showCreateModal && (
        <FormModal
          title="Tạo chỉ tiêu định kỳ"
          description="Áp dụng lặp lại theo tuần hoặc tháng cho nhân sự phụ trách."
          maxWidth="max-w-xl"
          closeOnBackdrop={false}
          onClose={() => setShowCreateModal(false)}
        >
          <form onSubmit={handleCreate} className="space-y-4">
            <label className="grid gap-1 text-xs font-medium text-mist-300">
              Tên đầu việc chỉ tiêu *
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ví dụ: Đăng bài Content Fanpage / Quay video TikTok"
                className="field h-10 text-sm"
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="grid gap-1 text-xs font-medium text-mist-300">
                Nhóm việc
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as TargetCategory)}
                  className="field h-10 text-xs"
                >
                  <option value="CONTENT">Content</option>
                  <option value="VIDEO">Video</option>
                  <option value="SOCIAL">Social</option>
                  <option value="SEO">SEO</option>
                  <option value="OTHER">Khác</option>
                </select>
              </label>

              <label className="grid gap-1 text-xs font-medium text-mist-300">
                Số lượng yêu cầu *
                <input
                  type="number"
                  min={1}
                  max={10000}
                  required
                  value={targetCount}
                  onChange={(e) => setTargetCount(Math.max(1, Number(e.target.value) || 1))}
                  className="field h-10 text-xs"
                />
              </label>

              <label className="grid gap-1 text-xs font-medium text-mist-300">
                Đơn vị tính
                <input
                  value={unitLabel}
                  onChange={(e) => setUnitLabel(e.target.value)}
                  placeholder="bài / video / task"
                  className="field h-10 text-xs"
                />
              </label>
            </div>

            <label className="grid gap-1 text-xs font-medium text-mist-300">
              Ngày kết thúc (tùy chọn)
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="field h-10 text-xs"
              />
            </label>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-mist-300">
                Nhân sự phụ trách ({selectedAssigneeIds.length}) *
              </span>
              <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-ink-700 bg-ink-900/60 p-2">
                {staffOptions.map((u) => {
                  const active = selectedAssigneeIds.includes(u._id)
                  return (
                    <button
                      key={u._id}
                      type="button"
                      onClick={() => toggleAssignee(u._id)}
                      className={`rounded-lg px-2.5 py-1 text-xs transition ${
                        active
                          ? 'bg-rev/20 font-medium text-rev ring-1 ring-rev/50'
                          : 'bg-ink-800 text-mist-300 hover:bg-ink-700'
                      }`}
                    >
                      {u.displayName || u.username}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-ink-700 pt-3">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="btn btn-ghost text-xs"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={submitting || !title.trim() || selectedAssigneeIds.length === 0}
                className="btn btn-primary px-4 text-xs"
              >
                {submitting ? 'Đang tạo...' : 'Tạo chỉ tiêu'}
              </button>
            </div>
          </form>
        </FormModal>
      )}

      {editingTarget && (
        <FormModal
          title={`Sửa chỉ tiêu · ${editingTarget.title}`}
          description="Không thể đổi tần suất tuần/tháng để tránh lệch dữ liệu các kỳ đã nộp."
          maxWidth="max-w-xl"
          closeOnBackdrop={false}
          onClose={() => setEditingTarget(null)}
        >
          <form onSubmit={handleUpdate} className="space-y-4">
            <label className="grid gap-1 text-xs font-medium text-mist-300">
              Tên đầu việc chỉ tiêu *
              <input
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="field h-10 text-sm"
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="grid gap-1 text-xs font-medium text-mist-300">
                Nhóm việc
                <select
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value as TargetCategory)}
                  className="field h-10 text-xs"
                >
                  <option value="CONTENT">Content</option>
                  <option value="VIDEO">Video</option>
                  <option value="SOCIAL">Social</option>
                  <option value="SEO">SEO</option>
                  <option value="OTHER">Khác</option>
                </select>
              </label>

              <label className="grid gap-1 text-xs font-medium text-mist-300">
                Số lượng yêu cầu *
                <input
                  type="number"
                  min={1}
                  max={10000}
                  required
                  value={editTargetCount}
                  onChange={(e) => setEditTargetCount(Math.max(1, Number(e.target.value) || 1))}
                  className="field h-10 text-xs"
                />
              </label>

              <label className="grid gap-1 text-xs font-medium text-mist-300">
                Đơn vị tính
                <input
                  value={editUnitLabel}
                  onChange={(e) => setEditUnitLabel(e.target.value)}
                  className="field h-10 text-xs"
                />
              </label>
            </div>

            <label className="grid gap-1 text-xs font-medium text-mist-300">
              Ngày kết thúc
              <input
                type="date"
                value={editEndDate}
                onChange={(e) => setEditEndDate(e.target.value)}
                className="field h-10 text-xs"
              />
            </label>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-mist-300">
                Nhân sự phụ trách ({editAssigneeIds.length}) *
              </span>
              <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-ink-700 bg-ink-900/60 p-2">
                {staffOptions.map((u) => {
                  const active = editAssigneeIds.includes(u._id)
                  return (
                    <button
                      key={u._id}
                      type="button"
                      onClick={() => toggleEditAssignee(u._id)}
                      className={`rounded-lg px-2.5 py-1 text-xs transition ${
                        active
                          ? 'bg-rev/20 font-medium text-rev ring-1 ring-rev/50'
                          : 'bg-ink-800 text-mist-300 hover:bg-ink-700'
                      }`}
                    >
                      {u.displayName || u.username}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-ink-700 pt-3">
              <button
                type="button"
                onClick={() => setEditingTarget(null)}
                className="btn btn-ghost text-xs"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={submitting || !editTitle.trim() || editAssigneeIds.length === 0}
                className="btn btn-primary px-4 text-xs"
              >
                {submitting ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            </div>
          </form>
        </FormModal>
      )}

      {loggingTarget && (
        <LogTargetModal
          title={loggingTarget.title}
          unitLabel={loggingTarget.unitLabel}
          periodKey={loggingTarget.periodKey}
          submitting={submitting}
          onSubmitLog={handleSubmitLog}
          onClose={() => setLoggingTarget(null)}
        />
      )}

      {viewingTarget && (
        <FormModal
          title={`Lịch sử nộp · ${viewingTarget.title}`}
          description={`Kỳ ${viewingTarget.periodKey} · Đã đạt ${viewingTarget.completedCount}/${viewingTarget.targetCount} ${viewingTarget.unitLabel}`}
          maxWidth="max-w-xl"
          closeOnBackdrop
          onClose={() => setViewingTargetId(null)}
        >
          {viewingTarget.logs.length === 0 ? (
            <p className="text-xs text-mist-400">Chưa có lần nộp nào trong kỳ này.</p>
          ) : (
            <ul className="space-y-2.5">
              {viewingTarget.logs.map((log) => (
                <li
                  key={log._id}
                  className="rounded-xl border border-ink-700/80 bg-ink-900/60 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-mist-100">
                      {log.submittedBy?.displayName || log.submittedBy?.username || 'Nhân sự'} (+
                      {log.quantity} {viewingTarget.unitLabel})
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-mist-400">
                        {new Date(log.createdAt).toLocaleString('vi-VN')}
                      </span>
                      {canDeleteLog(log) && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleDeleteLog(viewingTarget, log)}
                          className="btn btn-danger px-2 py-0.5 text-[11px]"
                        >
                          Xóa
                        </button>
                      )}
                    </div>
                  </div>
                  {log.proofUrl &&
                    (isSafeHttpUrl(log.proofUrl) ? (
                      <a
                        href={log.proofUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="mt-1 block truncate text-sky-400 hover:underline"
                      >
                        {log.proofUrl}
                      </a>
                    ) : (
                      // Dữ liệu cũ có thể không phải http(s): chỉ hiển thị chữ, không cho bấm
                      <span className="mt-1 block truncate text-mist-300">{log.proofUrl}</span>
                    ))}
                  {log.note && <p className="mt-1 text-mist-300">{log.note}</p>}
                </li>
              ))}
            </ul>
          )}
        </FormModal>
      )}
    </div>
  )
}