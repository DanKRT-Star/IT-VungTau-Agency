import { useMemo, useState } from 'react'
import { usePermissions } from '../../hooks/usePermissions'
import { useMultiSelect } from '../../hooks/useMultiSelect'
import { useVendorStore } from '../../stores/useVendorStore'
import { SupporterEditModal } from './SupporterEditModal'
import type { Supporter } from '../../types/vendor'
import { SUPPORT_ROLE_LABELS, supporterIdOf } from '../../utils/supportStaff'
import { Badge } from '../ui/Badge'
import { BulkActionBar, SelectionCheckbox } from '../ui/BulkActionBar'
import {
  AvatarCell,
  ContactCell,
  DataTable,
  RowActions,
  RowButton,
  TableEmptyRow,
  TableLoadingRow,
  Td,
  Tr,
  type TableColumn,
} from '../ui/DataTable'

export function SupporterTable({
  supporters,
  emptyMessage,
  loading: listLoading,
}: {
  supporters: Supporter[]
  emptyMessage: string
  loading?: boolean
}) {
  const { vendors, deleteSupporter, bulkDeleteSupporters, loading: storeLoading } = useVendorStore()
  const loading = Boolean(listLoading) || storeLoading
  const { canManageSupporters: canEdit, canDeleteSupporters: canDelete } = usePermissions()
  const [editingSupporter, setEditingSupporter] = useState<Supporter | null>(null)

  const getManagedVendors = (s: Supporter) =>
    s.vendors ??
    vendors.filter((v) => (v.supporterIds ?? []).some((item) => supporterIdOf(item) === s._id))

  const selectableIds = useMemo(
    () => (canDelete ? supporters.map((s) => s._id) : []),
    [canDelete, supporters]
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

  const handleDelete = (s: Supporter) => {
    if (window.confirm(`Xóa người hỗ trợ "${s.fullName}"?`)) {
      void deleteSupporter(s._id)
    }
  }

  const handleBulkDelete = async () => {
    if (!canDelete || selectedCount === 0) return
    if (!window.confirm(`Bạn có chắc chắn muốn xóa ${selectedCount} người hỗ trợ đã chọn?`)) return
    const result = await bulkDeleteSupporters(selectedIds)
    if (result && result.deletedCount > 0) {
      clearSelection()
    }
  }

  const columns: TableColumn[] = [
    ...(canDelete
      ? [
          {
            label: (
              <SelectionCheckbox
                checked={allSelected}
                indeterminate={someSelected}
                disabled={loading || selectableIds.length === 0}
                onChange={toggleAll}
                aria-label="Chọn tất cả người hỗ trợ trên trang này"
              />
            ),
            className: 'w-10',
          },
        ]
      : []),
    { label: 'Họ tên' },
    { label: 'Vai trò' },
    { label: 'Phương thức liên lạc' },
    { label: 'Phụ trách NCC' },
    { label: 'Ghi chú' },
    { label: 'Thao tác' },
  ]

  return (
    <div className="space-y-3">
      {canDelete && (
        <BulkActionBar
          selectedCount={selectedCount}
          totalSelectable={selectableIds.length}
          allSelected={allSelected}
          someSelected={someSelected}
          loading={loading}
          itemLabel="người hỗ trợ"
          mobileOnlySelectAll
          onToggleAll={toggleAll}
          onClear={clearSelection}
          onDeleteSelected={() => void handleBulkDelete()}
        />
      )}

      {/* Mobile Card View */}
      <div className="space-y-3 md:hidden">
        {supporters.length === 0 ? (
          <div className="rounded-xl p-4 text-sm text-mist-400">
            {loading ? 'Đang tải người hỗ trợ...' : emptyMessage}
          </div>
        ) : (
          supporters.map((s) => {
            const managed = getManagedVendors(s)
            const selected = isSelected(s._id)
            return (
              <div
                key={s._id}
                className={`space-y-2.5 rounded-xl surface p-3.5 ${
                  selected ? 'border-rev bg-rev/5' : ''
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {canDelete && (
                    <SelectionCheckbox
                      checked={selected}
                      disabled={loading}
                      onChange={() => toggleOne(s._id)}
                      aria-label={`Chọn người hỗ trợ ${s.fullName}`}
                      className="mt-0.5 shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="truncate font-medium text-mist-100">{s.fullName}</p>
                    <p className="mt-0.5 text-xs text-mist-400 tabular-nums">
                      {s.phone || 'Chưa có SĐT'}
                    </p>
                  </div>
                </div>

                {managed.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {managed.map((v) => (
                      <Badge key={v._id} tone="brand">
                        {v.name}
                      </Badge>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-end gap-1.5 border-t border-mist-800/60 pt-2.5">
                  {canEdit && (
                    <RowButton kind="edit" onClick={() => setEditingSupporter(s)}>
                      Sửa
                    </RowButton>
                  )}
                  {canDelete && (
                    <RowButton kind="danger" disabled={loading} onClick={() => handleDelete(s)}>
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
          {supporters.length === 0 ? (
            loading ? (
              <TableLoadingRow colSpan={columns.length} label="Đang tải người hỗ trợ" />
            ) : (
              <TableEmptyRow colSpan={columns.length}>{emptyMessage}</TableEmptyRow>
            )
          ) : (
            supporters.map((s, i) => {
              const managed = getManagedVendors(s)
              const selected = isSelected(s._id)
              return (
                <Tr key={s._id} index={i} className={selected ? 'bg-rev/5' : ''}>
                  {canDelete && (
                    <Td className="w-10">
                      <SelectionCheckbox
                        checked={selected}
                        disabled={loading}
                        onChange={() => toggleOne(s._id)}
                        aria-label={`Chọn người hỗ trợ ${s.fullName}`}
                      />
                    </Td>
                  )}
                  <Td>
                    <AvatarCell name={s.fullName} />
                  </Td>
                  <Td>
                    {s.role ? (
                      <Badge tone="neutral">{SUPPORT_ROLE_LABELS[s.role]}</Badge>
                    ) : (
                      <span className="text-xs text-mist-400">Chưa có</span>
                    )}
                  </Td>
                  <Td>
                    <ContactCell phone={s.phone} email={s.email} />
                  </Td>
                  <Td>
                    {managed.length === 0 ? (
                      <span className="text-xs text-mist-400">Chưa có</span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {managed.map((v) => (
                          <Badge key={v._id} tone="brand">
                            {v.name}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </Td>
                  <Td className="text-xs text-mist-300">{s.note || '—'}</Td>
                  <Td align="right">
                    <RowActions>
                      {canEdit && (
                        <RowButton kind="edit" onClick={() => setEditingSupporter(s)}>
                          Sửa
                        </RowButton>
                      )}
                      {canDelete && (
                        <RowButton
                          kind="danger"
                          disabled={loading}
                          onClick={() => handleDelete(s)}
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

      <SupporterEditModal supporter={editingSupporter} onClose={() => setEditingSupporter(null)} />
    </div>
  )
}
