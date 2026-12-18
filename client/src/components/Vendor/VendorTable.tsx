import { useMemo, useState } from 'react'
import { usePermissions } from '../../hooks/usePermissions'
import { useMultiSelect } from '../../hooks/useMultiSelect'
import { useVendorStore } from '../../stores/useVendorStore'
import type { Vendor } from '../../types/vendor'
import { getVendorSupporters } from '../../utils/supportStaff'
import { VendorEditModal } from './VendorEditModal'
import { BulkActionBar, SelectionCheckbox } from '../ui/BulkActionBar'
import {
  AvatarCell,
  DataTable,
  RowActions,
  RowButton,
  TableEmptyRow,
  TableLoadingRow,
  Td,
  Tr,
  type TableColumn,
} from '../ui/DataTable'

export function VendorTable({
  vendors,
  emptyMessage,
  loading: listLoading,
}: {
  vendors: Vendor[]
  emptyMessage: string
  loading?: boolean
}) {
  const { loading: storeLoading, deleteVendor, bulkDeleteVendors } = useVendorStore()
  const loading = Boolean(listLoading) || storeLoading
  const { canManageVendors: canEdit, canDeleteVendors: canDelete } = usePermissions()
  const [editingVendor, setEditingVendor] = useState<Vendor | null>(null)

  const selectableIds = useMemo(
    () => (canDelete ? vendors.map((v) => v._id) : []),
    [canDelete, vendors]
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

  const handleDelete = (v: Vendor) => {
    if (window.confirm(`Xóa nhà cung cấp "${v.name}"?`)) {
      void deleteVendor(v._id)
    }
  }

  const handleBulkDelete = async () => {
    if (!canDelete || selectedCount === 0) return
    if (!window.confirm(`Bạn có chắc chắn muốn xóa ${selectedCount} nhà cung cấp đã chọn?`)) return
    const result = await bulkDeleteVendors(selectedIds)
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
                aria-label="Chọn tất cả nhà cung cấp trên trang này"
              />
            ),
            className: 'w-10',
          },
        ]
      : []),
    { label: 'Tên NCC' },
    { label: 'Mã số thuế' },
    { label: 'PM / Kinh doanh NCC' },
    { label: 'Địa chỉ' },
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
          itemLabel="nhà cung cấp"
          mobileOnlySelectAll
          onToggleAll={toggleAll}
          onClear={clearSelection}
          onDeleteSelected={() => void handleBulkDelete()}
        />
      )}

      {/* Mobile Card View */}
      <div className="space-y-3 md:hidden">
        {vendors.length === 0 ? (
          <div className="rounded-xl p-4 text-sm text-mist-400">
            {loading ? 'Đang tải nhà cung cấp...' : emptyMessage}
          </div>
        ) : (
          vendors.map((v) => {
            const { pm, sales } = getVendorSupporters(v)
            const selected = isSelected(v._id)

            return (
              <div
                key={v._id}
                className={`space-y-2.5 surface rounded-xl p-3.5 ${
                  selected ? 'border-rev bg-rev/5' : ''
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {canDelete && (
                    <SelectionCheckbox
                      checked={selected}
                      disabled={loading}
                      onChange={() => toggleOne(v._id)}
                      aria-label={`Chọn nhà cung cấp ${v.name}`}
                      className="mt-0.5 shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="truncate font-medium text-mist-100">{v.name}</p>
                    <p className="mt-0.5 truncate text-xs text-mist-400">
                      {pm || sales
                        ? [pm && `PM: ${pm.fullName}`, sales && `KD: ${sales.fullName}`]
                            .filter(Boolean)
                            .join(' · ')
                        : 'Chưa gán người hỗ trợ'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-mist-800/60 pt-2.5">
                  <RowButton kind="detail" to={`/vendors/${v._id}`}>
                    Chi tiết
                  </RowButton>
                  {canEdit && (
                    <RowButton kind="edit" onClick={() => setEditingVendor(v)}>
                      Sửa
                    </RowButton>
                  )}
                  {canDelete && (
                    <RowButton kind="danger" disabled={loading} onClick={() => handleDelete(v)}>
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
          {vendors.length === 0 ? (
            loading ? (
              <TableLoadingRow colSpan={columns.length} label="Đang tải nhà cung cấp" />
            ) : (
              <TableEmptyRow colSpan={columns.length}>{emptyMessage}</TableEmptyRow>
            )
          ) : (
            vendors.map((v, i) => {
              const { pm, sales } = getVendorSupporters(v)
              const selected = isSelected(v._id)

              return (
                <Tr key={v._id} index={i} className={selected ? 'bg-rev/5' : ''}>
                  {canDelete && (
                    <Td className="w-10">
                      <SelectionCheckbox
                        checked={selected}
                        disabled={loading}
                        onChange={() => toggleOne(v._id)}
                        aria-label={`Chọn nhà cung cấp ${v.name}`}
                      />
                    </Td>
                  )}
                  <Td>
                    <AvatarCell name={v.name} to={`/vendors/${v._id}`} />
                  </Td>
                  <Td className="text-mist-300 tabular-nums">{v.taxCode || '-'}</Td>
                  <Td>
                    {pm || sales ? (
                      <div className="space-y-0.5 text-xs text-mist-300">
                        <div>PM: {pm ? `${pm.fullName} (${pm.phone})` : '—'}</div>
                        <div>KD: {sales ? `${sales.fullName} (${sales.phone})` : '—'}</div>
                      </div>
                    ) : (
                      <span className="text-mist-400">Chưa gán</span>
                    )}
                  </Td>
                  <Td className="text-mist-300">{v.address || '-'}</Td>
                  <Td align="right">
                    <RowActions>
                      <RowButton kind="detail" to={`/vendors/${v._id}`}>
                        Chi tiết
                      </RowButton>
                      {canEdit && (
                        <RowButton kind="edit" onClick={() => setEditingVendor(v)}>
                          Sửa
                        </RowButton>
                      )}
                      {canDelete && (
                        <RowButton
                          kind="danger"
                          disabled={loading}
                          onClick={() => handleDelete(v)}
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

      <VendorEditModal vendor={editingVendor} onClose={() => setEditingVendor(null)} />
    </div>
  )
}