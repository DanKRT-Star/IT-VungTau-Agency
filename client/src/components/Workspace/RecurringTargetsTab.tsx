import { useEffect, useState, type FormEvent } from 'react'
import { useTargetStore } from '../../stores/useTargetStore'
import type {
  CreateTargetLogPayload,
  RecurringTargetItem,
  TargetAssigneeUser,
  TargetCategory,
} from '../../types/target'
import { FormModal } from '../ui/FormModal'
import { LogTargetModal } from './LogTarrgetModal'
import { Reveal } from '../Animation/Reveal'

interface Props {
  canManage: boolean
  staffOptions: TargetAssigneeUser[]
}

export function RecurringTargetsTab({ canManage, staffOptions }: Props) {
  const {
    frequency,
    periodKey,
    items,
    loading,
    submitting,
    error,
    fetchTargets,
    createTarget,
    addTargetLog,
    archiveTarget,
  } = useTargetStore()

  const [showCreateModal, setShowCreateModal] = useState(false)
  const [loggingTarget, setLoggingTarget] = useState<RecurringTargetItem | null>(null)
  const [viewingTargetId, setViewingTargetId] = useState<string | null>(null)

  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<TargetCategory>('CONTENT')
  const [targetCount, setTargetCount] = useState(10)
  const [unitLabel, setUnitLabel] = useState('bài')
  const [selectedAssigneeIds, setSelectedAssigneeIds] = useState<string[]>([])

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
    })
    if (ok) {
      setTitle('')
      setSelectedAssigneeIds([])
      setShowCreateModal(false)
    }
  }

  const handleSubmitLog = async (payload: CreateTargetLogPayload) => {
    if (!loggingTarget) return false
    return addTargetLog(loggingTarget._id, payload)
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
            <Reveal>
                <div key={item._id} className="surface flex flex-col justify-between gap-4 p-4">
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

                <div className="flex items-center justify-between gap-2 border-t border-ink-700/80 pt-3">
                    <div className="flex items-center gap-1.5">
                    <button
                        type="button"
                        onClick={() => setViewingTargetId(item._id)}
                        className="btn btn-ghost text-xs"
                    >
                        Lịch sử nộp ({item.logs.length})
                    </button>
                    {canManage && (
                        <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleArchive(item)}
                        className="btn btn-danger text-xs"
                        >
                        Lưu trữ
                        </button>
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
                    <span className="text-[11px] text-mist-400">
                      {new Date(log.createdAt).toLocaleString('vi-VN')}
                    </span>
                  </div>
                  {log.proofUrl && (
                    <a
                      href={log.proofUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 block truncate text-sky-400 hover:underline"
                    >
                      {log.proofUrl}
                    </a>
                  )}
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