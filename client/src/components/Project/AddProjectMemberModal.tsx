import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useProjectStore } from '../../stores/useProjectStore'
import { useStaffStore } from '../../stores/useStaffStore'
import type { Project } from '../../types/project'
import { FormModal } from '../ui/FormModal'

interface AddProjectMemberModalProps {
  project: Project
  onClose: () => void
}

export function AddProjectMemberModal({ project, onClose }: AddProjectMemberModalProps) {
  const { staffAccounts, fetchStaffAccounts, loading: staffLoading } = useStaffStore()
  const { addProjectMember, loading: submitting } = useProjectStore()

  const [selectedUserId, setSelectedUserId] = useState('')
  const [role, setRole] = useState<'MEMBER' | 'VIEWER'>('MEMBER')

  useEffect(() => {
    fetchStaffAccounts()
  }, [fetchStaffAccounts])

  // Loại bỏ người đã là lead hoặc đã có trong danh sách members và tài khoản bị khóa
  const availableUsers = useMemo(() => {
    const leadId =
      project.leadId && typeof project.leadId === 'object' ? project.leadId._id : project.leadId
    const existingIds = new Set(
      (project.members ?? []).map((m) =>
        typeof m.user === 'object' && m.user ? m.user._id : String(m.user)
      )
    )

    return staffAccounts.filter((u) => u.isActive && u._id !== leadId && !existingIds.has(u._id))
  }, [staffAccounts, project])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!selectedUserId) return
    const ok = await addProjectMember(project._id, { userId: selectedUserId, role })
    if (ok) onClose()
  }

  return (
    <FormModal
      title="Thêm thành viên vào dự án"
      onClose={onClose}
      maxWidth="max-w-md"
      busy={submitting}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="grid gap-1.5 text-xs font-medium text-mist-300">
          Nhân viên
          <select
            value={selectedUserId}
            onChange={(e) => setSelectedUserId(e.target.value)}
            disabled={staffLoading || submitting}
            className="field h-10"
            required
          >
            <option value="">
              {staffLoading ? 'Đang tải danh sách...' : '-- Chọn nhân viên --'}
            </option>
            {availableUsers.map((u) => (
              <option key={u._id} value={u._id}>
                {u.displayName} (@{u.username} - {u.role.toUpperCase()})
              </option>
            ))}
          </select>
        </label>

        <label className="grid gap-1.5 text-xs font-medium text-mist-300">
          Vai trò
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as 'MEMBER' | 'VIEWER')}
            disabled={submitting}
            className="field h-10"
          >
            <option value="MEMBER">Thành viên (MEMBER)</option>
            <option value="VIEWER">Chỉ xem (VIEWER)</option>
          </select>
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} disabled={submitting} className="btn btn-ghost">
            Hủy
          </button>
          <button type="submit" disabled={!selectedUserId || submitting} className="btn btn-soft">
            {submitting ? 'Đang thêm...' : 'Thêm thành viên'}
          </button>
        </div>
      </form>
    </FormModal>
  )
}