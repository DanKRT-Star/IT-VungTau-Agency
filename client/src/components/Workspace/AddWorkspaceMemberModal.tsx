import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useStaffStore } from '../../stores/useStaffStore'
import { useWorkspaceStore } from '../../stores/useWorkspaceStore'
import type { WorkspaceMemberRole } from '../../types/workspace'
import { FormModal } from '../ui/FormModal'

interface AddWorkspaceMemberModalProps {
  workspaceId: string
  existingUserIds: string[]
  onAdded?: () => void
  onClose: () => void
}

export function AddWorkspaceMemberModal({
  workspaceId,
  existingUserIds,
  onAdded,
  onClose,
}: AddWorkspaceMemberModalProps) {
  const { staffAccounts, fetchStaffAccounts, loading: staffLoading } = useStaffStore()
  const { addMember, saving: submitting } = useWorkspaceStore()

  const [selectedUserId, setSelectedUserId] = useState('')
  const [role, setRole] = useState<WorkspaceMemberRole>('MEMBER')

  useEffect(() => {
    void fetchStaffAccounts()
  }, [fetchStaffAccounts])

  const availableUsers = useMemo(() => {
    const existingSet = new Set(existingUserIds)
    return staffAccounts.filter(
      (u) => u.isActive && !existingSet.has(u._id)
    )
  }, [staffAccounts, existingUserIds])

  const selectedUser = useMemo(
    () => availableUsers.find((u) => u._id === selectedUserId) || null,
    [availableUsers, selectedUserId]
  )
  const canBeLead = selectedUser?.role === 'pm'

  const handleSelectUser = (nextId: string) => {
    setSelectedUserId(nextId)
    const nextUser = availableUsers.find((u) => u._id === nextId)
    if (role === 'LEAD' && nextUser?.role !== 'pm') {
      setRole('MEMBER')
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!selectedUserId) return
    const ok = await addMember(workspaceId, { userId: selectedUserId, role })
    if (ok) {
      onAdded?.()
      onClose()
    }
  }

  return (
    <FormModal
      title="Thêm thành viên vào workspace"
      onClose={onClose}
      maxWidth="max-w-md"
      busy={submitting}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="grid gap-1.5 text-xs font-medium text-mist-300">
          Nhân viên
          <select
            value={selectedUserId}
            onChange={(e) => handleSelectUser(e.target.value)}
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
          Vai trò trong workspace
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as WorkspaceMemberRole)}
            disabled={submitting}
            className="field h-10"
          >
            <option value="MEMBER">Thành viên (MEMBER)</option>
            <option value="VIEWER">Chỉ xem (VIEWER)</option>
            <option value="LEAD" disabled={!canBeLead}>
              Phụ trách / Lead (LEAD){!canBeLead ? ' — chỉ tài khoản PM' : ''}
            </option>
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
