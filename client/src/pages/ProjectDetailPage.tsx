import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Reveal } from '../components/Animation/Reveal'
import { CancelSelectedItemsModal } from '../components/Project/CancelSelectedItemsModal'
import { ProjectEditModal } from '../components/Project/ProjectEditModal'
import { ProjectHistorySection } from '../components/Project/ProjectHistorySection'
import { ProjectMemberView } from '../components/Project/ProjectMemberView'
import { ProjectOverviewCard } from '../components/Project/ProjectOverviewCard'
import { ProjectServiceItemsCard } from '../components/Project/ProjectServiceItemsCard'
import { RenewSelectedItemsModal } from '../components/Project/RenewSelectedItemsModal'
import { useAuthStore } from '../stores/useAuthStore'
import { useProjectStore } from '../stores/useProjectStore'
import type { ProjectMemberItem, ProjectServiceItem } from '../types/project'
import { getProjectPermissions } from '../utils/projectPermissions'
import { ProjectMembersSection } from '../components/Project/ProjectMembersSection'

export function ProjectDetailPage() {
  const { id: projectId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  

  const user = useAuthStore((s) => s.user)

  const {
    projects,
    fetchProjectById,
    deleteProject,
    undoCancelServiceItem,
    removeProjectMember,
    loading,
    error,
  } = useProjectStore()

  const [isEditing, setIsEditing] = useState(false)
  const [renewingItemIds, setRenewingItemIds] = useState<string[] | null>(null)
  const [cancellingItemIds, setCancellingItemIds] = useState<string[] | null>(null)
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([])
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null)

  useEffect(() => {
    if (projectId) fetchProjectById(projectId)
  }, [fetchProjectById, projectId])

  const project = useMemo(
    () => projects.find((p) => p._id === projectId),
    [projects, projectId]
  )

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
        <p className="text-sm text-mist-300">{error || 'Không tìm thấy thông tin dự án.'}</p>
        <button
          type="button"
          onClick={() => navigate('/projects')}
          className="mt-3 text-xs font-semibold text-rev hover:underline"
        >
          ← Quay lại danh sách Dự án
        </button>
      </div>
    )
  }

  const { canSeeFinance, canEdit, canDelete } = getProjectPermissions(project, user)

  // Thành viên dự án (không phải admin hoặc lead): chỉ xem thông tin công việc, không có giá/tài chính
  if (!canSeeFinance) {
    return <ProjectMemberView project={project} onBack={() => navigate('/projects')} />
  }

  const handleDelete = async () => {
    if (!window.confirm(`Bạn có chắc chắn muốn xóa dự án "${project.projectName}"?`)) return
    await deleteProject(project._id)
    if (!useProjectStore.getState().error) navigate('/projects')
  }

  const handleUndoCancel = async (item: ProjectServiceItem) => {
    if (!item._id) return
    if (window.confirm(`Bỏ yêu cầu hủy gói "${item.packageName}"?`)) {
      await undoCancelServiceItem(project._id, item._id)
    }
  }

  const handleUndoSelectedCancels = async (items: ProjectServiceItem[]) => {
    const validItems = items.filter((item) => item._id)
    if (validItems.length === 0) return
    const names = validItems.map((item) => `• ${item.packageName}`).join('\n')
    if (!window.confirm(`Bỏ yêu cầu hủy cho ${validItems.length} gói?\n\n${names}`)) return

    for (const item of validItems) {
      const updated = await undoCancelServiceItem(project._id, item._id!)
      if (!updated) return
      setSelectedItemIds((current) => current.filter((id) => id !== item._id))
    }
  }

  const handleRemoveMember = async (member: ProjectMemberItem) => {
    const memberUser = typeof member.user === 'object' && member.user ? member.user : null
    const name = memberUser ? memberUser.displayName || memberUser.username : 'thành viên này'
    if (!window.confirm(`Xóa "${name}" khỏi dự án "${project.projectName}"?`)) return

    setRemovingMemberId(member._id)
    try {
      await removeProjectMember(project._id, member._id)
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
          className="inline-flex items-center text-xs font-medium text-mist-400 transition-colors hover:text-mist-100"
        >
          ← Quay lại danh sách Dự án
        </button>
        <div className="flex items-center gap-2">
          {canEdit && (
            <button type="button" onClick={() => setIsEditing(true)} className="btn btn-warning">
              Chỉnh sửa dự án
            </button>
          )}
          {canDelete && (
            <button type="button" onClick={handleDelete} className="btn btn-danger">
              Xóa dự án
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="alert-error">
          {error}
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
        <ProjectServiceItemsCard
          items={project.serviceItems || []}
          canEdit={canEdit}
          selectedItemIds={selectedItemIds}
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

      {renewingItemIds && (
        <RenewSelectedItemsModal
          projectId={project._id}
          items={project.serviceItems.filter(
            (item) => item._id && renewingItemIds.includes(item._id)
          )}
          onItemProcessed={markRenewedItem}
          onClose={() => setRenewingItemIds(null)}
        />
      )}
      {cancellingItemIds && (
        <CancelSelectedItemsModal
          projectId={project._id}
          items={project.serviceItems.filter(
            (item) => item._id && cancellingItemIds.includes(item._id)
          )}
          onItemProcessed={markCancelledItem}
          onClose={() => setCancellingItemIds(null)}
        />
      )}
    </div>
  )
}