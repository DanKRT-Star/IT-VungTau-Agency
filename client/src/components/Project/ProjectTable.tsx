import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuthStore } from '../../stores/useAuthStore'
import { useProjectStore } from '../../stores/useProjectStore'
import { ProjectEditModal } from './ProjectEditModal'
import type { Project } from '../../types/project'
import { PROJECT_STATUS } from '../../utils/serviceItem'
import { getProjectPermissions } from '../../utils/projectPermissions'
import { getRemainingDaysCeil } from '../../utils/date'
import { Badge } from '../ui/Badge'
import {
  DataTable,
  RowActions,
  RowButton,
  TableEmptyRow,
  TableLoadingRow,
  Td,
  Tr,
} from '../ui/DataTable'

const COLUMNS = [
  { label: 'Dự án / Khách hàng' },
  { label: 'Dịch vụ' },
  { label: 'Hạn còn lại' },
  { label: 'Trạng thái' },
  { label: 'Thao tác', align: 'right' as const },
]

export function ProjectTable({
  projects,
  loading = false,
  emptyMessage = 'Chưa có dự án nào.',
}: {
  projects: Project[]
  loading?: boolean
  emptyMessage?: string
}) {
  const { deleteProject } = useProjectStore()
  const user = useAuthStore((s) => s.user)
  const [editingProject, setEditingProject] = useState<Project | null>(null)
  const [nowMs] = useState(() => Date.now())

  const getCustomerName = (customerId: Project['customerId']) => {
    if (typeof customerId === 'object' && customerId !== null) {
      return customerId.fullName
    }
    return customerId || '-'
  }

  const getLeadName = (leadId: Project['leadId']) => {
    if (typeof leadId === 'object' && leadId !== null) {
      return leadId.displayName
    }
    return leadId || 'Chưa gán'
  }

  const handleDelete = (p: Project, blockReason: string | null) => {
    if (blockReason) return
    if (window.confirm(`Xóa dự án "${p.projectName}"?`)) {
      deleteProject(p._id)
    }
  }

  return (
    <>
      {/* Mobile Card View */}
      <div className="space-y-3 md:hidden">
        {loading && projects.length === 0 ? (
          <div className="rounded-xl p-4 text-sm text-mist-400">Đang tải dự án...</div>
        ) : projects.length === 0 ? (
          <div className="rounded-xl  p-4 text-sm text-mist-400">
            {emptyMessage}
          </div>
        ) : (
          projects.map((p) => {
            const { canEdit, canDelete, deleteBlockReason } = getProjectPermissions(p, user, nowMs)
            const statusBadge = PROJECT_STATUS[p.status] || {
              label: p.status,
              className: 'border-ink-600 bg-ink-700 text-mist-300',
            }

            return (
              <div
                key={p._id}
                className="space-y-2.5 rounded-xl surface p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      to={`/projects/${p._id}`}
                      className="block truncate font-medium text-mist-100 transition-colors hover:text-rev"
                    >
                      {p.projectName}
                    </Link>
                    <p className="mt-0.5 truncate text-xs text-mist-400">
                      KH: {getCustomerName(p.customerId)}
                    </p>
                  </div>
                  <Badge className={statusBadge.className}>{statusBadge.label}</Badge>
                </div>

                {p.serviceItems && p.serviceItems.length > 0 && (
                  <ul className="space-y-1 border-tpt-2 text-xs">
                    {p.serviceItems.map((item, itemIdx) => {
                      const remaining = getRemainingDaysCeil(item.endDate, nowMs, {
                        warnDays: 30,
                      })
                      return (
                        <li key={item._id || itemIdx} className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium text-mist-200">
                            {item.packageName}
                          </span>
                          <span className={`shrink-0 ${remaining.className}`}>
                            {remaining.label}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                )}

                <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-mist-800/60 pt-2.5">
                  <RowButton kind="detail" to={`/projects/${p._id}`}>
                    Chi tiết
                  </RowButton>
                  {canEdit && (
                    <RowButton kind="edit" onClick={() => setEditingProject(p)}>
                      Sửa
                    </RowButton>
                  )}
                  {canDelete && (
                    <RowButton
                      kind="danger"
                      disabled={Boolean(deleteBlockReason)}
                      title={deleteBlockReason || undefined}
                      onClick={() => handleDelete(p, deleteBlockReason)}
                    >
                      Xóa
                    </RowButton>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Desktop Table View */}
      <div className="hidden md:block">
        <DataTable columns={COLUMNS}>
          {loading ? (
            <TableLoadingRow colSpan={5} label="Đang tải dự án" />
          ) : projects.length === 0 ? (
            <TableEmptyRow colSpan={5}>{emptyMessage}</TableEmptyRow>
          ) : (
            projects.map((p, i) => {
              // Chỉ admin/lead mới sửa được; chỉ admin mới xóa được (khớp quyền ở backend)
              const { canEdit, canDelete, deleteBlockReason } = getProjectPermissions(p, user, nowMs)
              const statusBadge = PROJECT_STATUS[p.status] || {
                label: p.status,
                className: 'border-ink-600 bg-ink-700 text-mist-300',
              }

              return (
                <Tr key={p._id} index={i} className="align-top">
                  <Td>
                    <Link
                      to={`/projects/${p._id}`}
                      className="font-medium text-mist-100 transition-colors hover:text-rev"
                    >
                      {p.projectName}
                    </Link>
                    <div className="mt-0.5 text-xs text-mist-400">
                      KH: {getCustomerName(p.customerId)}
                    </div>
                    <div className="mt-0.5 text-xs text-mist-400">
                      Quản lý dự án: {getLeadName(p.leadId)}
                    </div>
                  </Td>

                  <Td>
                    {!p.serviceItems || p.serviceItems.length === 0 ? (
                      <span className="text-xs text-mist-400">Chưa có dịch vụ</span>
                    ) : (
                      <ul className="space-y-1.5 text-xs">
                        {p.serviceItems.map((item, itemIdx) => (
                          <li key={item._id || itemIdx} className="font-medium text-mist-100">
                            {item.packageName}
                          </li>
                        ))}
                      </ul>
                    )}
                  </Td>

                  <Td>
                    {!p.serviceItems || p.serviceItems.length === 0 ? (
                      <span className="text-xs text-mist-400">—</span>
                    ) : (
                      <ul className="space-y-1.5 text-xs tabular-nums">
                        {p.serviceItems.map((item, itemIdx) => {
                          const remaining = getRemainingDaysCeil(item.endDate, nowMs, {
                            warnDays: 30,
                          })
                          return (
                            <li key={item._id || itemIdx} className={remaining.className}>
                              {remaining.label}
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </Td>

                  <Td>
                    <Badge className={statusBadge.className}>{statusBadge.label}</Badge>
                  </Td>

                  <Td align="right">
                    <RowActions>
                      <RowButton kind="detail" to={`/projects/${p._id}`}>
                        Chi tiết
                      </RowButton>
                      {canEdit && (
                        <RowButton kind="edit" onClick={() => setEditingProject(p)}>
                          Sửa
                        </RowButton>
                      )}
                      {canDelete && (
                        <RowButton
                          kind="danger"
                          disabled={Boolean(deleteBlockReason)}
                          title={deleteBlockReason || undefined}
                          onClick={() => handleDelete(p, deleteBlockReason)}
                        >
                          Xóa
                        </RowButton>
                      )}
                    </RowActions>
                  </Td>
                </Tr>
              )
            })
          )}
        </DataTable>
      </div>

      {editingProject && (
        <ProjectEditModal project={editingProject} onClose={() => setEditingProject(null)} />
      )}
    </>
  )
}