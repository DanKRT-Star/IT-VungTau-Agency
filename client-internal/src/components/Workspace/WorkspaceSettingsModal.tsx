import { Archive as IconArchive, Save as IconSave, X as IconX } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useAuthStore } from '../../stores/useAuthStore'
import { useProjectStore } from '../../stores/useProjectStore'
import { useWorkspaceStore } from '../../stores/useWorkspaceStore'
import type { WorkspaceMeta } from '../../types/workspace'
import { FormModal } from '../ui/FormModal'
import { SearchableSelect } from '../ui/SearchAbleSelect'
import { hasPermission, PERM } from '../../utils/permissions'

interface WorkspaceSettingsModalProps {
  workspace: WorkspaceMeta
  onArchived?: () => void
  onClose: () => void
}

export function WorkspaceSettingsModal({
  workspace,
  onArchived,
  onClose,
}: WorkspaceSettingsModalProps) {
  const user = useAuthStore((s) => s.user)
  const userId = user?._id
  const canViewProjects = hasPermission(user, PERM.projectView)
  const canViewAllProjects = hasPermission(user, PERM.projectViewAll)

  const {
    boards,
    saving,
    fetchWorkspace,
    updateWorkspace,
    linkProject,
    unlinkProject,
    archiveWorkspace,
  } = useWorkspaceStore()
  const { projects, fetchProjects } = useProjectStore()

  const [name, setName] = useState(workspace.name)
  const [description, setDescription] = useState(workspace.description || '')
  const [selectedProjectId, setSelectedProjectId] = useState(workspace.project?._id || '')
  const [formError, setFormError] = useState('')

  useEffect(() => {
    void fetchWorkspace()
    if (canViewProjects) void fetchProjects()
  }, [canViewProjects, fetchWorkspace, fetchProjects])

  const takenByOther = useMemo(() => {
    const ids = new Set<string>()
    for (const b of boards) {
      if (b._id !== workspace._id && b.project?._id) {
        ids.add(b.project._id)
      }
    }
    return ids
  }, [boards, workspace._id])

  const projectOptions = useMemo(
    () =>
      projects
        .filter((p) => {
          if (takenByOther.has(p._id)) return false
          if (canViewAllProjects) return true
          const pLeadId = typeof p.leadId === 'object' && p.leadId ? p.leadId._id : p.leadId
          return !!userId && pLeadId === userId
        })
        .map((p) => {
          const customerName =
            typeof p.customerId === 'object' && p.customerId ? p.customerId.fullName : ''
          return {
            value: p._id,
            label: p.projectName,
            subLabel: customerName || undefined,
          }
        }),
    [projects, takenByOther, canViewAllProjects, userId]
  )

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    const cleanName = name.trim().replace(/\s+/g, ' ')
    if (!cleanName || cleanName.length > 100) {
      setFormError('Tên workspace phải từ 1 đến 100 ký tự.')
      return
    }
    if (description.trim().length > 1000) {
      setFormError('Mô tả tối đa 1000 ký tự.')
      return
    }
    setFormError('')

    const infoChanged =
      cleanName !== workspace.name || description.trim() !== (workspace.description || '')
    if (infoChanged) {
      const updated = await updateWorkspace(workspace._id, {
        name: cleanName,
        description: description.trim(),
      })
      if (!updated) {
        setFormError(useWorkspaceStore.getState().error || 'Không cập nhật được workspace.')
        return
      }
    }

    const currentProjectId = workspace.project?._id || ''
    if (selectedProjectId !== currentProjectId) {
      const linked = selectedProjectId
        ? await linkProject(workspace._id, selectedProjectId)
        : await unlinkProject(workspace._id)
      if (!linked) {
        setFormError(
          useWorkspaceStore.getState().error || 'Không cập nhật được liên kết dự án.'
        )
        return
      }
    }

    onClose()
  }

  const handleArchive = async () => {
    const confirmMsg = workspace.project
      ? `Lưu trữ workspace "${workspace.name}"?\n\nWorkspace sẽ bị ẩn khỏi danh sách và gỡ liên kết khỏi dự án "${workspace.project.projectName}".`
      : `Lưu trữ workspace "${workspace.name}"?\n\nWorkspace sẽ bị ẩn khỏi danh sách.`
    if (!window.confirm(confirmMsg)) return
    const ok = await archiveWorkspace(workspace._id)
    if (ok) {
      onArchived?.()
      onClose()
    } else {
      setFormError(useWorkspaceStore.getState().error || 'Không lưu trữ được workspace.')
    }
  }

  return (
    <FormModal
      title="Cài đặt workspace"
      description="Cập nhật thông tin, liên kết dự án hoặc lưu trữ workspace."
      maxWidth="max-w-lg"
      closeOnBackdrop={false}
      busy={saving}
      onClose={onClose}
    >
      <form onSubmit={handleSave} className="space-y-4">
        {formError && (
          <div role="alert" className="alert-error">
            {formError}
          </div>
        )}

        <label className="grid gap-1 text-xs font-medium text-fg-soft">
          Tên workspace *
          <input
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="field h-10 text-sm"
          />
        </label>

        <label className="grid gap-1 text-xs font-medium text-fg-soft">
          Mô tả
          <textarea
            rows={3}
            maxLength={1000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Mô tả mục tiêu hoặc ghi chú của workspace..."
            className="field resize-y py-2 text-sm"
          />
        </label>

        <div>
          <label className="label">Dự án liên kết</label>
          <SearchableSelect
            ariaLabel="Dự án liên kết"
            placeholder="Tìm dự án để liên kết..."
            emptyOptionLabel="-- Không liên kết (Workspace độc lập) --"
            options={projectOptions}
            value={selectedProjectId}
            onChange={setSelectedProjectId}
          />
          <p className="mt-1 text-xs text-fg-muted">
            Khi gỡ liên kết, bảng công việc và thẻ vẫn giữ nguyên dưới dạng workspace độc lập.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleArchive()}
            className="gap-1.5 btn btn-danger text-xs" title={'Lưu trữ workspace'}>
            <IconArchive className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">Lưu trữ workspace</span>
          </button>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="gap-1.5 btn btn-ghost text-xs"
            >
              <IconX className="size-4 shrink-0" aria-hidden />
              <span>Hủy</span>
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="gap-1.5 btn btn-primary px-4 text-xs" title={saving ? 'Đang lưu...' : 'Lưu thay đổi'}>
              <IconSave className="size-4 shrink-0" aria-hidden />
              <span className="max-sm:sr-only">{saving ? 'Đang lưu...' : 'Lưu thay đổi'}</span>
            </button>
          </div>
        </div>
      </form>
    </FormModal>
  )
}
