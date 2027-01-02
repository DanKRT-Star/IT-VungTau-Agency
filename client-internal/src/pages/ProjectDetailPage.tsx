import { ArrowRight, Pencil as IconPencil, Trash2 as IconTrash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Reveal } from '../components/Animation/Reveal'
import { AddServiceItemsModal } from '../components/Project/AddServiceItemsModal'
import { CancelSelectedItemsModal } from '../components/Project/CancelSelectedItemsModal'
import { ProjectEditModal } from '../components/Project/ProjectEditModal'
import { ProjectHandoverCard } from '../components/Project/ProjectHandoverCard'
import { ProjectHistorySection } from '../components/Project/ProjectHistorySection'
import { ProjectMemberView } from '../components/Project/ProjectMemberView'
import { ProjectOverviewCard } from '../components/Project/ProjectOverviewCard'
import { ProjectServiceItemsCard } from '../components/Project/ProjectServiceItemsCard'
import { RenewSelectedItemsModal } from '../components/Project/RenewSelectedItemsModal'
import { UndoCancelItemModal } from '../components/Project/UndoCancelItemModal'
import { useAuthStore } from '../stores/useAuthStore'
import { useProjectStore } from '../stores/useProjectStore'
import { useTicketConfig } from '../hooks/useTicketConfig'
import { useWorkspaceStore } from '../stores/useWorkspaceStore'
import type { ProjectMemberItem, ProjectServiceItem } from '../types/project'
import { getProjectPermissions } from '../utils/projectPermissions'
import { ProjectMembersSection } from '../components/Project/ProjectMembersSection'

export function ProjectDetailPage() {
  const { id: projectId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [dismissedExecuteKey, setDismissedExecuteKey] = useState<string | null>(null)
  

  const user = useAuthStore((s) => s.user)

  const {
    projects,
    fetchProjectById,
    deleteProject,
    undoCancelServiceItem,
    loading,
    error,
  } = useProjectStore()
  const { requireServiceTicket } = useTicketConfig()
  const removeWorkspaceMember = useWorkspaceStore((s) => s.removeMember)

  const [isEditing, setIsEditing] = useState(false)
  const [isAddingItems, setIsAddingItems] = useState(false)
  const [renewingItemIds, setRenewingItemIds] = useState<string[] | null>(null)
  const [cancellingItemIds, setCancellingItemIds] = useState<string[] | null>(null)
  const [undoingItem, setUndoingItem] = useState<ProjectServiceItem | null>(null)
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([])
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null)
  const [nowMs] = useState(() => Date.now())

  useEffect(() => {
    if (projectId) fetchProjectById(projectId)
  }, [fetchProjectById, projectId])

  const project = useMemo(
    () => projects.find((p) => p._id === projectId),
    [projects, projectId]
  )

  const urlExec = searchParams.get('execute')
  const urlTicketId = searchParams.get('ticketId') || undefined
  const urlExecuteKey = urlExec && urlTicketId ? `${urlExec}:${urlTicketId}` : null
  const activeUrlExecute =
    project && urlExecuteKey && dismissedExecuteKey !== urlExecuteKey ? urlExec : null

  const clearExecuteParams = () => {
    if (urlExecuteKey) setDismissedExecuteKey(urlExecuteKey)
    if (searchParams.has('execute') || searchParams.has('ticketId')) {
      const next = new URLSearchParams(searchParams)
      next.delete('execute')
      next.delete('ticketId')
      setSearchParams(next, { replace: true })
    }
  }

  if (!project && loading) {
    return (
      <div className="space-y-5" role="status" aria-label="Đang tải thông tin dự án">
        <div className="shimmer h-44 rounded-2xl" />
        <div className="shimmer h-56 rounded-2xl" />
      </div>
    )
  }

  if (!project) {
    return (
      <div className="surface p-8 text-center">
        <p className="text-sm text-fg-soft">{error || 'Không tìm thấy thông tin dự án.'}</p>
        <button
          type="button"
          onClick={() => navigate('/projects')}
          className="mt-3 text-xs font-semibold text-success hover:underline"
        >
          ← Quay lại danh sách Dự án
        </button>
      </div>
    )
  }

  const { canSeeFinance, canEdit, canDelete, deleteBlockReason } = getProjectPermissions(
    project,
    user,
    nowMs
  )

  // Thành viên dự án (không phải admin hoặc lead): chỉ xem thông tin công việc, không có giá/tài chính
  if (!canSeeFinance) {
    return <ProjectMemberView project={project} onBack={() => navigate('/projects')} />
  }

  const handleDelete = async () => {
    if (deleteBlockReason) return
    const confirmed = window.confirm(
      `Xóa vĩnh viễn dự án "${project.projectName}"?\n\n` +
        'Hóa đơn, số liệu doanh thu, nhật ký và workspace liên kết (nếu có, sẽ được gỡ liên kết) vẫn được giữ lại.'
    )
    if (!confirmed) return
    const deleted = await deleteProject(project._id)
    if (deleted) navigate('/projects')
  }

  const handleUndoCancel = async (item: ProjectServiceItem) => {
    if (!item._id) return
    if (requireServiceTicket) {
      setUndoingItem(item)
      return
    }
    if (window.confirm(`Bỏ yêu cầu hủy gói "${item.packageName}"?`)) {
      await undoCancelServiceItem(project._id, item._id)
    }
  }

  const handleUndoSelectedCancels = async (items: ProjectServiceItem[]) => {
    const validItems = items.filter((item) => item._id)
    if (validItems.length === 0) return
    if (requireServiceTicket) {
      setUndoingItem(validItems[0])
      return
    }
    const names = validItems.map((item) => `• ${item.packageName}`).join('\n')
    if (!window.confirm(`Bỏ yêu cầu hủy cho ${validItems.length} gói?\n\n${names}`)) return

    for (const item of validItems) {
      const updated = await undoCancelServiceItem(project._id, item._id!)
      if (!updated) return
      setSelectedItemIds((current) => current.filter((id) => id !== item._id))
    }
  }

  const handleRemoveMember = async (member: ProjectMemberItem) => {
    const workspace = project.workspace
    if (!workspace) return
    const memberUser = typeof member.user === 'object' && member.user ? member.user : null
    const name = memberUser ? memberUser.displayName || memberUser.username : 'thành viên này'
    if (!window.confirm(`Xóa "${name}" khỏi workspace "${workspace.name}"?`)) return

    setRemovingMemberId(member._id)
    try {
      const ok = await removeWorkspaceMember(workspace._id, member._id)
      if (ok) await fetchProjectById(project._id)
    } finally {
      setRemovingMemberId(null)
    }
  }

  const toggleSelectedItem = (itemId: string) => {
    setSelectedItemIds((current) =>
      current.includes(itemId) ? current.filter((id) => id !== itemId) : [...current, itemId]
    )
  }

  const markRenewedItem = (itemId: string) => {
    setSelectedItemIds((current) => current.filter((id) => id !== itemId))
    setRenewingItemIds((current) => current?.filter((id) => id !== itemId) ?? null)
  }

  const markCancelledItem = (itemId: string) => {
    setSelectedItemIds((current) => current.filter((id) => id !== itemId))
    setCancellingItemIds((current) => current?.filter((id) => id !== itemId) ?? null)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('/projects')}
          className="inline-flex items-center text-xs font-medium text-fg-muted transition-colors hover:text-fg"
        >
          ← Quay lại danh sách Dự án
        </button>
        <div className="flex items-center gap-2">
          {canEdit && (
            <button type="button" onClick={() => setIsEditing(true)} className="gap-1.5 btn btn-warning" title={'Chỉnh sửa dự án'}>
              <IconPencil className="size-4 shrink-0" aria-hidden />
              <span className="max-sm:sr-only">Chỉnh sửa dự án</span>
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              disabled={Boolean(deleteBlockReason)}
              title={deleteBlockReason || undefined}
              onClick={handleDelete}
              className="gap-1.5 btn btn-danger disabled:cursor-not-allowed disabled:opacity-50"
            >
              <IconTrash2 className="size-4 shrink-0" aria-hidden />
              <span className="max-sm:sr-only">Xóa dự án</span>
            </button>
          )}
        </div>
      </div>

      {canDelete && deleteBlockReason && (
        <p className="text-right text-xs text-fg-muted">{deleteBlockReason}.</p>
      )}

      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      {project.status === 'DRAFT' && (
        <div
          role="status"
          className="alert-warning flex flex-wrap items-center justify-between gap-3"
        >
          <span>
            Dự án đang <strong>chờ thanh toán</strong>. Xác nhận đã thu tiền hóa đơn ban đầu để
            tự động kích hoạt dự án, bắt đầu tính hạn các gói dịch vụ và mở chức năng thêm / gia hạn gói.
          </span>
          <Link to="/invoices" className="gap-1.5 btn btn-soft shrink-0 text-xs">
            <span>Đi tới Hóa đơn</span>
            <ArrowRight className="size-3.5 shrink-0" aria-hidden />
          </Link>
        </div>
      )}

      {project.status === 'PAUSED' &&
        (project.serviceItems || []).some((item) => item.status === 'EXPIRED') && (
          <div role="status" className="alert-warning">
            Dự án đang tạm dừng vì có gói dịch vụ đã hết hạn:{' '}
            {project.serviceItems
              .filter((item) => item.status === 'EXPIRED')
              .map((item) => item.packageName)
              .join(', ')}
            . Gia hạn hoặc xác nhận hủy các gói này để dự án tự kích hoạt lại.
          </div>
        )}

      <Reveal>
        <ProjectOverviewCard project={project} />
      </Reveal>

      <Reveal>
        <ProjectHandoverCard
          key={`${project._id}-${project.handover?.acceptanceStatus || 'NONE'}-${project.handover?.deliveredAt || ''}`}
          project={project}
          canEdit={canEdit}
          onUpdated={() => void fetchProjectById(project._id)}
        />
      </Reveal>

      <Reveal>
        <ProjectServiceItemsCard
          items={project.serviceItems || []}
          canEdit={canEdit}
          canAddItems={canEdit && project.status !== 'CANCELLED' && project.status !== 'DRAFT'}
          selectedItemIds={selectedItemIds}
          onAddItems={() => setIsAddingItems(true)}
          onToggleItem={toggleSelectedItem}
          onRenewSingle={(item) => setRenewingItemIds(item._id ? [item._id] : null)}
          onCancelSingle={(item) => setCancellingItemIds(item._id ? [item._id] : null)}
          onUndoCancelSingle={handleUndoCancel}
          onRenewSelected={setRenewingItemIds}
          onCancelSelected={setCancellingItemIds}
          onUndoSelectedCancels={handleUndoSelectedCancels}
        />
      </Reveal>

      <Reveal>
        <ProjectMembersSection
          project={project}
          onRemoveMember={handleRemoveMember}
          removingMemberId={removingMemberId}
        />
      </Reveal>

      <Reveal>
        <ProjectHistorySection history={project.history} />
      </Reveal>

      {isEditing && <ProjectEditModal project={project} onClose={() => setIsEditing(false)} />}

      {(isAddingItems || activeUrlExecute === 'SERVICE_ADD') && (
        <AddServiceItemsModal
          project={project}
          initialTicketId={activeUrlExecute === 'SERVICE_ADD' ? urlTicketId : undefined}
          onClose={() => {
            setIsAddingItems(false)
            clearExecuteParams()
          }}
        />
      )}

      {(() => {
        const defaultRenewItem =
          activeUrlExecute === 'SERVICE_RENEW'
            ? (project.serviceItems || []).find((it) => it._id && it.status !== 'CANCELLED')
            : undefined
        const effectiveRenewIds =
          renewingItemIds ??
          (activeUrlExecute === 'SERVICE_RENEW'
            ? defaultRenewItem?._id
              ? [defaultRenewItem._id]
              : []
            : null)
        if (!effectiveRenewIds) return null
        return (
          <RenewSelectedItemsModal
            projectId={project._id}
            items={project.serviceItems.filter(
              (item) => item._id && effectiveRenewIds.includes(item._id)
            )}
            initialTicketId={activeUrlExecute === 'SERVICE_RENEW' ? urlTicketId : undefined}
            onApplyTicketItemIds={(ids) => setRenewingItemIds(ids)}
            onItemProcessed={markRenewedItem}
            onClose={() => {
              setRenewingItemIds(null)
              clearExecuteParams()
            }}
          />
        )
      })()}
      {(() => {
        const defaultCancelItem =
          activeUrlExecute === 'CANCEL'
            ? (project.serviceItems || []).find((it) => it._id && it.status !== 'CANCELLED')
            : undefined
        const effectiveCancelIds =
          cancellingItemIds ??
          (activeUrlExecute === 'CANCEL'
            ? defaultCancelItem?._id
              ? [defaultCancelItem._id]
              : []
            : null)
        if (!effectiveCancelIds) return null
        return (
          <CancelSelectedItemsModal
            projectId={project._id}
            items={project.serviceItems.filter(
              (item) => item._id && effectiveCancelIds.includes(item._id)
            )}
            initialTicketId={activeUrlExecute === 'CANCEL' ? urlTicketId : undefined}
            onApplyTicketItemIds={(ids) => setCancellingItemIds(ids)}
            onItemProcessed={markCancelledItem}
            onClose={() => {
              setCancellingItemIds(null)
              clearExecuteParams()
            }}
          />
        )
      })()}
      {(() => {
        const effectiveUndoItem =
          undoingItem ??
          (activeUrlExecute === 'UNDO_CANCEL'
            ? (project.serviceItems || []).find((it) => it._id && it.cancelAtEnd) ?? null
            : null)
        if (!effectiveUndoItem) return null
        return (
          <UndoCancelItemModal
            projectId={project._id}
            item={effectiveUndoItem}
            initialTicketId={activeUrlExecute === 'UNDO_CANCEL' ? urlTicketId : undefined}
            onApplyTicketItemId={(itemId) => {
              const match = project.serviceItems.find((it) => it._id === itemId)
              if (match) setUndoingItem(match)
            }}
            onDone={(itemId) =>
              setSelectedItemIds((current) => current.filter((id) => id !== itemId))
            }
            onClose={() => {
              setUndoingItem(null)
              clearExecuteParams()
            }}
          />
        )
      })()}
    </div>
  )
}