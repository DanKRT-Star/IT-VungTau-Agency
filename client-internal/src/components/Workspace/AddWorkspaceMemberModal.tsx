import { X as IconX } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useStaffStore } from '../../stores/useStaffStore'
import { useWorkspaceStore } from '../../stores/useWorkspaceStore'
import type { WorkspaceMemberRole } from '../../types/workspace'
import { FormModal } from '../ui/FormModal'
import { ListToolbar } from '../ui/ListToolbar'
import {
  AvatarCell,
  DataTable,
  TableEmptyRow,
  TableLoadingRow,
  Td,
  Tr,
  type TableColumn,
} from '../ui/DataTable'
import { PERM } from '../../utils/permissions'
import { usePermissions } from '../../hooks/usePermissions'

interface AddWorkspaceMemberModalProps {
  workspaceId: string
  existingUserIds: string[]
  onAdded?: () => void
  onClose: () => void
}

// Bỏ dấu tiếng Việt + chữ thường để tìm "nguyen" ra được "Nguyễn"
const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()

export function AddWorkspaceMemberModal({
  workspaceId,
  existingUserIds,
  onAdded,
  onClose,
}: AddWorkspaceMemberModalProps) {
  const {
    staffAccounts,
    fetchStaffAccounts,
    loading: staffLoading,
    error: staffError,
  } = useStaffStore()
  const { addMembersBulk, saving: submitting } = useWorkspaceStore()
  const { canViewStaff } = usePermissions()

  const [query, setQuery] = useState('')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [role, setRole] = useState<WorkspaceMemberRole>('MEMBER')

  useEffect(() => {
    if (canViewStaff) void fetchStaffAccounts()
  }, [canViewStaff, fetchStaffAccounts])

  const availableUsers = useMemo(() => {
    const existingSet = new Set(existingUserIds)
    return staffAccounts.filter((u) => u.isActive && !existingSet.has(u._id))
  }, [staffAccounts, existingUserIds])

  const filteredUsers = useMemo(() => {
    const keyword = normalize(query)
    if (!keyword) return availableUsers
    return availableUsers.filter((u) =>
      normalize(`${u.displayName ?? ''} ${u.username ?? ''} ${u.role}`).includes(keyword)
    )
  }, [availableUsers, query])

  // Người đã chọn vẫn được giữ khi đổi từ khóa tìm kiếm
  const selectedUsers = useMemo(
    () => availableUsers.filter((u) => selectedIds.has(u._id)),
    [availableUsers, selectedIds]
  )

  // Chỉ cho chọn LEAD khi tất cả người đã chọn đều có quyền làm Lead dự án
  const canBeLead =
    selectedUsers.length > 0 &&
    selectedUsers.every((u) => u.canBeLead ?? u.permissions?.includes(PERM.projectLead) ?? false)
  const effectiveRole: WorkspaceMemberRole = role === 'LEAD' && !canBeLead ? 'MEMBER' : role

  const filteredIds = filteredUsers.map((u) => u._id)
  const selectedInFiltered = filteredIds.filter((id) => selectedIds.has(id)).length
  const allFilteredSelected = filteredIds.length > 0 && selectedInFiltered === filteredIds.length

  const selectAllRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = selectedInFiltered > 0 && !allFilteredSelected
    }
  }, [selectedInFiltered, allFilteredSelected])

  const toggleUser = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  // Chọn / bỏ chọn tất cả người đang hiển thị (theo kết quả lọc)
  const toggleAllFiltered = () =>
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (allFilteredSelected) filteredIds.forEach((id) => next.delete(id))
      else filteredIds.forEach((id) => next.add(id))
      return next
    })

  const handleSubmit = async () => {
    if (selectedUsers.length === 0) return
    const result = await addMembersBulk(
      workspaceId,
      selectedUsers.map((u) => ({ userId: u._id, role: effectiveRole }))
    )
    // Không ai được thêm: giữ modal mở để chọn lại (toast đã báo lý do)
    if (result && result.addedCount > 0) {
      onAdded?.()
      onClose()
    }
  }

  const columns: TableColumn[] = [
    {
      label: (
        <input
          ref={selectAllRef}
          type="checkbox"
          checked={allFilteredSelected}
          disabled={filteredIds.length === 0 || submitting}
          onChange={toggleAllFiltered}
          aria-label="Chọn tất cả nhân viên đang hiển thị"
        />
      ),
      className: 'w-10',
    },
    { label: 'Nhân viên' },
    { label: 'Tài khoản' },
    { label: 'Loại', className: 'w-24' },
  ]

  return (
    <FormModal
      title="Thêm thành viên vào workspace"
      onClose={onClose}
      maxWidth="max-w-2xl"
      busy={submitting}
    >
      <div className="space-y-4">
        <ListToolbar
          query={query}
          onQueryChange={setQuery}
          placeholder="Tìm theo tên hoặc tài khoản"
        />

        {!canViewStaff && (
          <div role="alert" className="alert-error py-2 text-xs">
            Bạn không có quyền xem danh sách nhân sự (staff.view).
          </div>
        )}
        {canViewStaff && staffError && (
          <div role="alert" className="alert-error py-2 text-xs">
            {staffError}
          </div>
        )}

        <div className="max-h-80 overflow-y-auto rounded-xl">
          <DataTable columns={columns} minWidth="min-w-120">
            {staffLoading ? (
              <TableLoadingRow colSpan={columns.length} rows={4} />
            ) : filteredUsers.length === 0 ? (
              <TableEmptyRow colSpan={columns.length}>
                {availableUsers.length === 0
                  ? 'Tất cả nhân viên đã có trong workspace'
                  : 'Không có nhân viên khớp với từ khóa'}
              </TableEmptyRow>
            ) : (
              filteredUsers.map((u) => {
                const checked = selectedIds.has(u._id)
                return (
                  <Tr
                    key={u._id}
                    className={`cursor-pointer ${checked ? 'bg-success/5' : ''}`}
                    onClick={() => !submitting && toggleUser(u._id)}
                  >
                    <Td>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={submitting}
                        onChange={() => toggleUser(u._id)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`Chọn ${u.displayName || u.username}`}
                      />
                    </Td>
                    <Td>
                      <AvatarCell name={u.displayName || u.username} />
                    </Td>
                    <Td className="text-xs text-fg-soft">
                      {u.username ? `@${u.username}` : '—'}
                    </Td>
                    <Td className="text-xs text-fg-soft">{u.role.toUpperCase()}</Td>
                  </Tr>
                )
              })
            )}
          </DataTable>
        </div>

        <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
          Vai trò trong workspace (áp dụng cho tất cả người đã chọn)
          <select
            value={effectiveRole}
            onChange={(e) => setRole(e.target.value as WorkspaceMemberRole)}
            disabled={submitting}
            className="field h-10"
          >
            <option value="MEMBER">Thành viên (MEMBER)</option>
            <option value="VIEWER">Chỉ xem (VIEWER)</option>
            <option value="LEAD" disabled={!canBeLead}>
              Phụ trách / Lead (LEAD){!canBeLead ? ' — chỉ khi tất cả người chọn là KT' : ''}
            </option>
          </select>
        </label>

        <div className="flex items-center justify-between gap-2 pt-2">
          <span className="text-xs text-fg-muted">Đã chọn {selectedUsers.length} người</span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} disabled={submitting} className="gap-1.5 btn btn-ghost">
              <IconX className="size-4 shrink-0" aria-hidden />
              <span>Hủy</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={selectedUsers.length === 0 || submitting}
              className="btn btn-soft"
            >
              {submitting
                ? 'Đang thêm...'
                : selectedUsers.length > 0
                  ? `Thêm ${selectedUsers.length} thành viên`
                  : 'Thêm thành viên'}
            </button>
          </div>
        </div>
      </div>
    </FormModal>
  )
}