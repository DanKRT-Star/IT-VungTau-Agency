import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuthStore } from '../../stores/useAuthStore'
import { useProjectStore } from '../../stores/useProjectStore'
import { ProjectEditModal } from './ProjectEditModal'
import type { Project, ProjectServiceItem } from '../../types/project'
import { PROJECT_STATUS } from '../../utils/serviceItem'
import { getProjectPermissions } from '../../utils/projectPermissions'
import { Badge } from '../ui/Badge'
import {
  DataTable,
  RowActions,
  RowButton,
  TableEmptyRow,
  Td,
  Tr,
} from '../ui/DataTable'

const MS_PER_DAY = 1000 * 60 * 60 * 24

const COLUMNS = [
  { label: 'Dự án / Khách hàng' },
  { label: 'Dịch vụ & Hạn còn lại' },
  { label: 'Trạng thái' },
  { label: 'Thao tác', align: 'right' as const },
]

const formatRemainingDays = (item: ProjectServiceItem, nowMs: number) => {
  if (!item.endDate) return 'Không có hạn'
  const endMs = new Date(item.endDate).getTime()
  if (Number.isNaN(endMs)) return 'Không có hạn'

  const diffDays = Math.ceil((endMs - nowMs) / MS_PER_DAY)
  if (diffDays > 0) return `Còn ${diffDays} ngày`
  if (diffDays === 0) return 'Hết hạn hôm nay'
  return `Quá hạn ${Math.abs(diffDays)} ngày`
}

export function ProjectTable({
  projects,
  emptyMessage = 'Chưa có dự án nào.',
}: {
  projects: Project[]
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

  const handleDelete = (p: Project) => {
    if (window.confirm(`Xóa dự án "${p.projectName}"?`)) {
      deleteProject(p._id)
    }
  }

  return (
    <>
      <DataTable columns={COLUMNS}>
        {projects.length === 0 ? (
          <TableEmptyRow colSpan={5}>{emptyMessage}</TableEmptyRow>
        ) : (
          projects.map((p, i) => {
            // Chỉ admin/lead mới sửa được; chỉ admin mới xóa được (khớp quyền ở backend)
            const { canEdit, canDelete } = getProjectPermissions(p, user)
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
                      {p.serviceItems.map((item, itemIdx) => {
                        const remainingText = formatRemainingDays(item, nowMs)
                        const endMs = item.endDate ? new Date(item.endDate).getTime() : NaN
                        const diffDays = Number.isNaN(endMs)
                          ? null
                          : Math.ceil((endMs - nowMs) / MS_PER_DAY)

                        // quá hạn = đỏ, sắp hết (<= 30 ngày) = vàng, còn dài = xanh bạc hà
                        const remainingClass =
                          diffDays === null
                            ? 'text-mist-400'
                            : diffDays <= 0
                              ? 'font-semibold text-danger'
                              : diffDays <= 30
                                ? 'font-semibold text-warning'
                                : 'font-medium text-profit'

                        return (
                          <li key={item._id || itemIdx} className="flex justify-between gap-2">
                            <span className="font-medium text-mist-100">{item.packageName}</span>
                            <span className={remainingClass}>{remainingText}</span>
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
                      <RowButton kind="danger" onClick={() => handleDelete(p)}>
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

      {editingProject && (
        <ProjectEditModal project={editingProject} onClose={() => setEditingProject(null)} />
      )}
    </>
  )
}