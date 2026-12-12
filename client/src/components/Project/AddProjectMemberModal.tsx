import { useEffect, useMemo, useState } from 'react'
import { useProjectStore } from '../../stores/useProjectStore'
import { useStaffStore } from '../../stores/useStaffStore'
import type { Project } from '../../types/project'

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
      project.leadId && typeof project.leadId === 'object'
        ? project.leadId._id
        : project.leadId
    const existingIds = new Set(
      (project.members ?? []).map((m) =>
        typeof m.user === 'object' && m.user ? m.user._id : String(m.user)
      )
    )

    return staffAccounts.filter(
      (u) => u.isActive && u._id !== leadId && !existingIds.has(u._id)
    )
  }, [staffAccounts, project])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedUserId) return
    const ok = await addProjectMember(project._id, { userId: selectedUserId, role })
    if (ok) onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-member-title"
    >
      <div className="surface w-full max-w-md p-5">
        <div className="flex items-center justify-between">
          <h3 id="add-member-title" className="text-base font-semibold text-mist-100">
            Thêm thành viên vào dự án
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-sm text-mist-400 hover:text-mist-100"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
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
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="btn btn-ghost"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={!selectedUserId || submitting}
              className="btn btn-soft"
            >
              {submitting ? 'Đang thêm...' : 'Thêm thành viên'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}