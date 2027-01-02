import { Plus as IconPlus, X as IconX } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useAuthStore } from '../../stores/useAuthStore'
import { useProjectStore } from '../../stores/useProjectStore'
import { useStaffStore } from '../../stores/useStaffStore'
import { useWorkspaceStore } from '../../stores/useWorkspaceStore'
import type { WorkspaceMeta } from '../../types/workspace'
import { FormModal } from '../ui/FormModal'
import { SearchableSelect } from '../ui/SearchAbleSelect'
import { hasPermission, PERM } from '../../utils/permissions'

interface WorkspaceCreateModalProps {
  defaultProjectId?: string
  defaultName?: string
  onCreated?: (workspace: WorkspaceMeta) => void
  onClose: () => void
}

export function WorkspaceCreateModal({
  defaultProjectId = '',
  defaultName = '',
  onCreated,
  onClose,
}: WorkspaceCreateModalProps) {
  const user = useAuthStore((s) => s.user)
  const userId = user?._id
  // Thấy mọi dự án để liên kết: cần project.view_all; chọn Lead: người không tự làm Lead được (vd admin)
  const canViewProjects = hasPermission(user, PERM.projectView)
  const canViewAllProjects = hasPermission(user, PERM.projectViewAll)
  const needsLeadPick = !hasPermission(user, PERM.projectLead)
  const canViewStaff = hasPermission(user, PERM.staffView)

  const { boards, saving, fetchWorkspace, createWorkspace } = useWorkspaceStore()
  const { projects, fetchProjects } = useProjectStore()
  const { staffAccounts, fetchStaffAccounts } = useStaffStore()

  const [name, setName] = useState(defaultName)
  const [description, setDescription] = useState('')
  const [projectId, setProjectId] = useState(defaultProjectId)
  const [leadId, setLeadId] = useState('')
  const [formError, setFormError] = useState('')

  useEffect(() => {
    void fetchWorkspace()
    if (canViewProjects) void fetchProjects()
    if (needsLeadPick && canViewStaff) void fetchStaffAccounts()
  }, [fetchWorkspace, fetchProjects, fetchStaffAccounts, canViewProjects, needsLeadPick, canViewStaff])

  const linkedProjectIds = useMemo(
    () => new Set(boards.map((b) => b.project?._id).filter(Boolean) as string[]),
    [boards]
  )

  const linkableProjects = useMemo(
    () =>
      projects.filter((p) => {
        if (linkedProjectIds.has(p._id) && p._id !== defaultProjectId) return false
        if (canViewAllProjects) return true
        const pLeadId = typeof p.leadId === 'object' && p.leadId ? p.leadId._id : p.leadId
        return !!userId && pLeadId === userId
      }),
    [projects, linkedProjectIds, defaultProjectId, canViewAllProjects, userId]
  )

  const projectOptions = useMemo(
    () =>
      linkableProjects.map((p) => {
        const customerName =
          typeof p.customerId === 'object' && p.customerId ? p.customerId.fullName : ''
        return {
          value: p._id,
          label: p.projectName,
          subLabel: customerName || undefined,
        }
      }),
    [linkableProjects]
  )

  const pmOptions = useMemo(
    () =>
      staffAccounts
        .filter(
          (a) => a.isActive && (a.canBeLead ?? a.permissions?.includes(PERM.projectLead) ?? false)
        )
        .map((pm) => ({
          value: pm._id,
          label: pm.displayName,
          subLabel: pm.email || undefined,
          keywords: pm.username || undefined,
        })),
    [staffAccounts]
  )

  const handleProjectChange = (nextProjectId: string) => {
    setProjectId(nextProjectId)
    if (!name.trim() && nextProjectId) {
      const matched = linkableProjects.find((p) => p._id === nextProjectId)
      if (matched) setName(matched.projectName.slice(0, 100))
    }
  }

  const handleSubmit = async (e: FormEvent) => {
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
    const created = await createWorkspace({
      name: cleanName,
      description: description.trim(),
      ...(projectId ? { projectId } : {}),
      ...(needsLeadPick && leadId ? { leadId } : {}),
    })
    if (created) {
      onCreated?.(created)
      onClose()
    } else {
      setFormError(useWorkspaceStore.getState().error || 'Không thể tạo workspace')
    }
  }

  return (
    <FormModal
      title="Tạo workspace mới"
      description="Workspace có thể hoạt động độc lập hoặc liên kết với một dự án."
      maxWidth="max-w-lg"
      closeOnBackdrop={false}
      busy={saving}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {formError && (
          <div role="alert" className="alert-error">
            {formError}
          </div>
        )}

        <label className="grid gap-1 text-xs font-medium text-fg-soft">
          Tên workspace *
          <input
            autoFocus
            required
            maxLength={100}
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              if (formError) setFormError('')
            }}
            placeholder="VD: Marketing Q4, Sprint Web ABC..."
            className="field h-10 text-sm"
          />
        </label>

        <label className="grid gap-1 text-xs font-medium text-fg-soft">
          Mô tả (tùy chọn)
          <textarea
            rows={3}
            maxLength={1000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Mục tiêu, phạm vi công việc của workspace..."
            className="field resize-y py-2 text-sm"
          />
        </label>

        <div>
          <label className="label">Liên kết dự án (tùy chọn)</label>
          <SearchableSelect
            ariaLabel="Liên kết dự án"
            placeholder="Tìm dự án chưa có workspace..."
            emptyOptionLabel="-- Không liên kết (Workspace độc lập) --"
            options={projectOptions}
            value={projectId}
            onChange={handleProjectChange}
            disabled={Boolean(defaultProjectId)}
          />
          <p className="mt-1 text-xs text-fg-muted">
            Mỗi dự án liên kết tối đa một workspace. Có thể liên kết hoặc gỡ sau.
          </p>
        </div>

        {needsLeadPick && (
          <div>
            <label className="label">Kĩ thuật phụ trách (tùy chọn)</label>
            <SearchableSelect
              ariaLabel="Kĩ thuật phụ trách workspace"
              placeholder="Tìm Kĩ thuật phụ trách..."
              emptyOptionLabel={
                projectId
                  ? '-- Mặc định lấy kĩ thuật phụ trách của dự án --'
                  : '-- Chưa gán Kĩ thuật phụ trách --'
              }
              options={pmOptions}
              value={leadId}
              onChange={setLeadId}
            />
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <button type="button" onClick={onClose} disabled={saving} className="gap-1.5 btn btn-ghost text-xs">
            <IconX className="size-4 shrink-0" aria-hidden />
            <span>Hủy</span>
          </button>
          <button
            type="submit"
            disabled={saving || !name.trim()}
            className="gap-1.5 btn btn-primary px-4 text-xs" title={saving ? 'Đang tạo...' : 'Tạo workspace'}>
            <IconPlus className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">{saving ? 'Đang tạo...' : 'Tạo workspace'}</span>
          </button>
        </div>
      </form>
    </FormModal>
  )
}
