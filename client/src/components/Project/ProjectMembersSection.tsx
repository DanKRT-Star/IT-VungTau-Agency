import { useState } from 'react'
import { useAuthStore } from '../../stores/useAuthStore'
import { getProjectPermissions } from '../../utils/projectPermissions'
import type { Project, ProjectMemberItem } from '../../types/project'
import { AddProjectMemberModal } from './AddProjectMemberModal'
import { AvatarCell, DataTable, RowActions, RowButton, TableEmptyRow, Td, Tr } from '../ui/DataTable'
import type { TableColumn } from '../ui/DataTable'
import { Badge } from '../ui/Badge'

interface ProjectMembersSectionProps {
  project: Project
  onRemoveMember?: (member: ProjectMemberItem) => Promise<void> | void
  removingMemberId?: string | null
}

export function ProjectMembersSection({
  project,
  onRemoveMember,
  removingMemberId = null,
}: ProjectMembersSectionProps) {
  const user = useAuthStore((s) => s.user)
  const { isAdmin, isLead } = getProjectPermissions(project, user)
  // Chỉ admin hoặc lead của dự án này được thêm/xóa thành viên (khớp quyền ở backend)
  const canManageMembers = isAdmin || isLead
  const [showAddModal, setShowAddModal] = useState(false)

  const lead = project.leadId && typeof project.leadId === 'object' ? project.leadId : null
  const members = project.members ?? []
  const hasAnyRow = Boolean(lead) || members.length > 0

  const columns: TableColumn[] = [
    { label: 'Thành viên' },
    { label: 'Tên đăng nhập' },
    { label: 'Email' },
    { label: 'Vai trò trong dự án' },
    ...(canManageMembers ? [{ label: 'Thao tác', align: 'right' as const }] : []),
  ]

  let rowIndex = 0

  return (
    <div className="space-y-3 surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-mist-100">Danh sách thành viên dự án</h2>

        {canManageMembers && (
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="btn btn-soft px-3.5 py-1.5 text-xs"
          >
            + Thêm thành viên
          </button>
        )}
      </div>

      <DataTable columns={columns} minWidth="min-w-175">
        {!hasAnyRow ? (
          <TableEmptyRow colSpan={columns.length}>
            Dự án chưa có Project Manager hay thành viên nào.
          </TableEmptyRow>
        ) : (
          <>
            {lead && (
              <Tr index={rowIndex++}>
                <Td>
                  <AvatarCell name={lead.displayName || lead.username} />
                </Td>
                <Td className="text-mist-300">@{lead.username}</Td>
                <Td className="text-mist-300">{lead.email || '-'}</Td>
                <Td>
                  <span className="inline-flex items-center rounded-full border border-rev/40 bg-rev/15 px-2.5 py-0.5 text-xs font-medium text-rev">
                    Project Manager
                  </span>
                </Td>
                {canManageMembers && (
                  <Td align="right" className="text-xs text-mist-400">
                    -
                  </Td>
                )}
              </Tr>
            )}

            {members.map((m) => {
              const memberUser = typeof m.user === 'object' && m.user ? m.user : null
              const name = memberUser
                ? memberUser.displayName || memberUser.username
                : 'Tài khoản không còn tồn tại'
              const username = memberUser?.username ? `@${memberUser.username}` : '-'
              const email = memberUser?.email || '-'
              const isBusy = removingMemberId === m._id

              return (
                <Tr key={m._id} index={rowIndex++}>
                  <Td>
                    <AvatarCell name={name} />
                  </Td>
                  <Td className="text-mist-300">{username}</Td>
                  <Td className="text-mist-300">{email}</Td>
                  <Td>
                    <Badge tone='neutral'>
                      {m.role === 'VIEWER' ? 'Chỉ xem' : 'Thành viên'}
                    </Badge>
                  </Td>
                  {canManageMembers && (
                    <Td align="right">
                      <RowActions>
                        <RowButton
                          kind="danger"
                          disabled={isBusy || !onRemoveMember}
                          onClick={() => onRemoveMember?.(m)}
                        >
                          {isBusy ? 'Đang xóa...' : 'Xóa'}
                        </RowButton>
                      </RowActions>
                    </Td>
                  )}
                </Tr>
              )
            })}
          </>
        )}
      </DataTable>

      {showAddModal && (
        <AddProjectMemberModal project={project} onClose={() => setShowAddModal(false)} />
      )}
    </div>
  )
}