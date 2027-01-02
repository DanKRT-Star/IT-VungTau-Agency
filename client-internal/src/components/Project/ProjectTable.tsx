import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuthStore } from '../../stores/useAuthStore'
import { useProjectStore } from '../../stores/useProjectStore'
import { useMultiSelect } from '../../hooks/useMultiSelect'
import { ProjectEditModal } from './ProjectEditModal'
import type { Project } from '../../types/project'
import { PROJECT_STATUS } from '../../utils/serviceItem'
import { getDeleteProjectBlockReason, getProjectPermissions } from '../../utils/projectPermissions'
import { getRemainingDaysCeil } from '../../utils/date'
import { Badge } from '../ui/Badge'
import { BulkActionBar, SelectionCheckbox } from '../ui/BulkActionBar'
import {
  DataTable,
  RowActions,
  RowButton,
  TableEmptyRow,
  TableLoadingRow,
  Td,
  Tr,
  type TableColumn,
} from '../ui/DataTable'
import { hasPermission, PERM } from '../../utils/permissions'

export function ProjectTable({
  projects,
  loading = false,
  emptyMessage = 'Chưa có dự án nào.',
}: {
  projects: Project[]
  loading?: boolean
  emptyMessage?: string
}) {
  const { loading: storeLoading, deleteProject, bulkDeleteProjects } = useProjectStore()
  const user = useAuthStore((s) => s.user)
  const [editingProject, setEditingProject] = useState<Project | null>(null)
  const [nowMs] = useState(() => Date.now())

  const canDeleteProjects = hasPermission(user, PERM.projectDelete)
  const busy = loading || storeLoading

  const selectableIds = useMemo(
    () =>
      canDeleteProjects
        ? projects.filter((p) => !getDeleteProjectBlockReason(p, nowMs)).map((p) => p._id)
        : [],
    [canDeleteProjects, projects, nowMs]
  )

  const {
    selectedIds,
    selectedCount,
    allSelected,
    someSelected,
    isSelected,
    toggleOne,
    toggleAll,
    clearSelection,
  } = useMultiSelect(selectableIds)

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
      void deleteProject(p._id)
    }
  }

  const handleBulkDelete = async () => {
    if (!canDeleteProjects || selectedCount === 0) return
    if (!window.confirm(`Bạn có chắc chắn muốn xóa ${selectedCount} dự án đã chọn?`)) return
    const result = await bulkDeleteProjects(selectedIds)
    if (result && result.deletedCount > 0) {
      clearSelection()
    }
  }

  const columns: TableColumn[] = [
    ...(canDeleteProjects
      ? [
          {
            label: (
              <SelectionCheckbox
                checked={allSelected}
                indeterminate={someSelected}
                disabled={busy || selectableIds.length === 0}
                onChange={toggleAll}
                aria-label="Chọn tất cả dự án có thể xóa trên trang này"
              />
            ),
            className: 'w-10',
          },
        ]
      : []),
    { label: 'Dự án / Khách hàng' },
    { label: 'Dịch vụ' },
    { label: 'Hạn còn lại' },
    { label: 'Trạng thái' },
    { label: 'Thao tác', align: 'right' as const },
  ]

  return (
    <div className="space-y-3">
      {canDeleteProjects && (
        <BulkActionBar
          selectedCount={selectedCount}
          totalSelectable={selectableIds.length}
          allSelected={allSelected}
          someSelected={someSelected}
          loading={busy}
          itemLabel="dự án"
          mobileOnlySelectAll
          onToggleAll={toggleAll}
          onClear={clearSelection}
          onDeleteSelected={() => void handleBulkDelete()}
        />
      )}

      {/* Mobile Card View */}
      <div className="space-y-3 md:hidden">
        {busy && projects.length === 0 ? (
          <div className="rounded-xl p-4 text-sm text-fg-muted">Đang tải dự án...</div>
        ) : projects.length === 0 ? (
          <div className="rounded-xl p-4 text-sm text-fg-muted">{emptyMessage}</div>
        ) : (
          projects.map((p) => {
            const { canEdit, canDelete, deleteBlockReason } = getProjectPermissions(p, user, nowMs)
            const statusBadge = PROJECT_STATUS[p.status] || {
              label: p.status,
              className: 'border-line-strong bg-hover text-fg-soft',
            }
            const selected = isSelected(p._id)

            return (
              <div
                key={p._id}
                className={`space-y-2.5 rounded-xl surface p-3.5 ${
                  selected ? 'border-success bg-success/5' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2.5">
                    {canDelete && (
                      <SelectionCheckbox
                        checked={selected}
                        disabled={busy || Boolean(deleteBlockReason)}
                        title={deleteBlockReason || undefined}
                        onChange={() => toggleOne(p._id)}
                        aria-label={`Chọn dự án ${p.projectName}`}
                        className="mt-0.5 shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <Link
                        to={`/projects/${p._id}`}
                        className="block truncate font-medium text-fg transition-colors hover:text-success"
                      >
                        {p.projectName}
                      </Link>
                      <p className="mt-0.5 truncate text-xs text-fg-muted">
                        KH: {getCustomerName(p.customerId)}
                      </p>
                    </div>
                  </div>
                  <Badge className={statusBadge.className}>{statusBadge.label}</Badge>
                </div>

                {p.serviceItems && p.serviceItems.length > 0 && (
                  <ul className="space-y-1 border-t pt-2 text-xs">
                    {p.serviceItems.map((item, itemIdx) => {
                      const isPending = p.status === 'DRAFT' || item.status === 'PENDING_PAYMENT'
                      const isInactive =
                        p.status === 'CANCELLED' ||
                        item.status === 'CANCELLED' ||
                        item.status === 'EXPIRED'
                      const remaining = isPending
                        ? { label: 'Chưa áp dụng', className: 'text-fg-muted' }
                        : isInactive
                          ? {
                              label: item.status === 'EXPIRED' ? 'Đã hết hạn' : 'Đã hủy',
                              className: 'text-fg-muted',
                            }
                          : getRemainingDaysCeil(item.endDate, nowMs, { warnDays: 30 })
                      return (
                        <li key={item._id || itemIdx} className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium text-fg-soft">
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

                <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-line pt-2.5">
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
                      disabled={busy || Boolean(deleteBlockReason)}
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
        <DataTable columns={columns}>
          {loading ? (
            <TableLoadingRow colSpan={columns.length} label="Đang tải dự án" />
          ) : projects.length === 0 ? (
            <TableEmptyRow colSpan={columns.length}>{emptyMessage}</TableEmptyRow>
          ) : (
            projects.map((p, i) => {
              // Chỉ admin/lead mới sửa được; chỉ admin mới xóa được (khớp quyền ở backend)
              const { canEdit, canDelete, deleteBlockReason } = getProjectPermissions(p, user, nowMs)
              const statusBadge = PROJECT_STATUS[p.status] || {
                label: p.status,
                className: 'border-line-strong bg-hover text-fg-soft',
              }
              const selected = isSelected(p._id)

              return (
                <Tr
                  key={p._id}
                  index={i}
                  className={`align-top ${selected ? 'bg-success/5' : ''}`}
                >
                  {canDeleteProjects && (
                    <Td className="w-10">
                      <SelectionCheckbox
                        checked={selected}
                        disabled={busy || Boolean(deleteBlockReason)}
                        title={deleteBlockReason || undefined}
                        onChange={() => toggleOne(p._id)}
                        aria-label={`Chọn dự án ${p.projectName}`}
                      />
                    </Td>
                  )}
                  <Td>
                    <Link
                      to={`/projects/${p._id}`}
                      className="font-medium text-fg transition-colors hover:text-success"
                    >
                      {p.projectName}
                    </Link>
                    <div className="mt-0.5 text-xs text-fg-muted">
                      KH: {getCustomerName(p.customerId)}
                    </div>
                    <div className="mt-0.5 text-xs text-fg-muted">
                      Quản lý dự án: {getLeadName(p.leadId)}
                    </div>
                  </Td>

                  <Td>
                    {!p.serviceItems || p.serviceItems.length === 0 ? (
                      <span className="text-xs text-fg-muted">Chưa có dịch vụ</span>
                    ) : (
                      <ul className="space-y-1.5 text-xs">
                        {p.serviceItems.map((item, itemIdx) => (
                          <li key={item._id || itemIdx} className="font-medium text-fg">
                            {item.packageName}
                          </li>
                        ))}
                      </ul>
                    )}
                  </Td>

                  <Td>
                    {!p.serviceItems || p.serviceItems.length === 0 ? (
                      <span className="text-xs text-fg-muted">—</span>
                    ) : (
                      <ul className="space-y-1.5 text-xs tabular-nums">
                        {p.serviceItems.map((item, itemIdx) => {
                          const isPending = p.status === 'DRAFT' || item.status === 'PENDING_PAYMENT'
                          const isInactive =
                            p.status === 'CANCELLED' ||
                            item.status === 'CANCELLED' ||
                            item.status === 'EXPIRED'
                          const remaining = isPending
                            ? { label: 'Chưa áp dụng', className: 'text-fg-muted' }
                            : isInactive
                              ? {
                                  label: item.status === 'EXPIRED' ? 'Đã hết hạn' : 'Đã hủy',
                                  className: 'text-fg-muted',
                                }
                              : getRemainingDaysCeil(item.endDate, nowMs, { warnDays: 30 })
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
                          disabled={busy || Boolean(deleteBlockReason)}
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
    </div>
  )
}
