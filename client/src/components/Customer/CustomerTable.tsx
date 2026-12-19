import { useMemo } from 'react'
import { useMultiSelect } from '../../hooks/useMultiSelect'
import type { Customer } from '../../types/customer'
import type { BulkDeleteResult } from '../../types/pagination'
import { getCustomerSupportStaff } from '../../utils/supportStaff'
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

interface Props {
  customers: Customer[]
  loading: boolean
  emptyMessage: string
  canEdit?: boolean
  canDelete?: boolean
  onEdit?: (customer: Customer) => void
  onDelete?: (customer: Customer) => void
  onBulkDelete?: (ids: string[]) => Promise<BulkDeleteResult | null>
}

export function CustomerTable({
  customers,
  loading,
  emptyMessage,
  canEdit = false,
  canDelete = false,
  onEdit,
  onDelete,
  onBulkDelete,
}: Props) {
  const selectionEnabled = canDelete && Boolean(onBulkDelete)
  const selectableIds = useMemo(
    () => (selectionEnabled ? customers.map((c) => c._id) : []),
    [selectionEnabled, customers]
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

  const handleBulkDelete = async () => {
    if (!onBulkDelete || selectedCount === 0) return
    if (!window.confirm(`Bạn có chắc chắn muốn xóa ${selectedCount} khách hàng đã chọn?`)) return
    const result = await onBulkDelete(selectedIds)
    if (result && result.deletedCount > 0) {
      clearSelection()
    }
  }

  const columns: TableColumn[] = [
    ...(selectionEnabled
      ? [
          {
            label: (
              <SelectionCheckbox
                checked={allSelected}
                indeterminate={someSelected}
                disabled={loading || selectableIds.length === 0}
                onChange={toggleAll}
                aria-label="Chọn tất cả khách hàng trên trang này"
              />
            ),
            className: 'w-10',
          },
        ]
      : []),
    { label: 'Họ tên / Doanh nghiệp' },
    { label: 'Loại / MST & CCCD' },
    { label: 'Phương thức liên lạc' },
    { label: 'PM / Kinh doanh' },
    { label: 'Thao tác' },
  ]

  return (
    <div className="space-y-3">
      {selectionEnabled && (
        <BulkActionBar
          selectedCount={selectedCount}
          totalSelectable={selectableIds.length}
          allSelected={allSelected}
          someSelected={someSelected}
          loading={loading}
          itemLabel="khách hàng"
          mobileOnlySelectAll
          onToggleAll={toggleAll}
          onClear={clearSelection}
          onDeleteSelected={() => void handleBulkDelete()}
        />
      )}

      {/* Mobile Card View */}
      <div className="space-y-3 md:hidden">
        {customers.length === 0 ? (
          <div className="rounded-xl p-4 text-sm text-mist-400">
            {loading ? 'Đang tải khách hàng...' : emptyMessage}
          </div>
        ) : (
          customers.map((c) => {
            const isBusiness = c.customerType === 'business'
            const taxOrId = (isBusiness ? c.taxCode : c.cccd) || '-'
            const selected = isSelected(c._id)
            const { pm, sales } = getCustomerSupportStaff(c)
            return (
              <div
                key={c._id}
                className={`space-y-2.5 rounded-xl surface p-3.5 ${
                  selected ? 'border-rev bg-rev/5' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2.5">
                    {selectionEnabled && (
                      <SelectionCheckbox
                        checked={selected}
                        disabled={loading}
                        onChange={() => toggleOne(c._id)}
                        aria-label={`Chọn khách hàng ${c.fullName}`}
                        className="mt-0.5 shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-medium text-mist-100">{c.fullName}</p>
                      <p className="mt-0.5 text-xs text-mist-400 tabular-nums">
                        {c.phone || 'Chưa có SĐT'}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-mist-400">
                        {pm || sales
                          ? [pm && `PM: ${pm.displayName}`, sales && `KD: ${sales.displayName}`]
                              .filter(Boolean)
                              .join(' · ')
                          : 'Chưa gán người phụ trách'}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge tone={isBusiness ? 'brand' : 'neutral'}>
                      {isBusiness ? 'Doanh nghiệp' : 'Cá nhân'}
                    </Badge>
                    <span className="text-xs text-mist-400 tabular-nums">
                      {isBusiness ? 'MST' : 'CCCD'}: {taxOrId}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-mist-800/60 pt-2.5">
                  <RowButton kind="detail" to={`/customers/${c._id}`}>
                    Chi tiết
                  </RowButton>
                  {canEdit && onEdit && (
                    <RowButton kind="edit" onClick={() => onEdit(c)}>
                      Sửa
                    </RowButton>
                  )}
                  {canDelete && onDelete && (
                    <RowButton kind="danger" disabled={loading} onClick={() => onDelete(c)}>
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
          {customers.length === 0 ? (
            loading ? (
              <TableLoadingRow colSpan={columns.length} label="Đang tải khách hàng" />
            ) : (
              <TableEmptyRow colSpan={columns.length}>{emptyMessage}</TableEmptyRow>
            )
          ) : (
            customers.map((c, i) => {
              const isBusiness = c.customerType === 'business'
              const taxOrId = (isBusiness ? c.taxCode : c.cccd) || '-'
              const selected = isSelected(c._id)
              const { pm, sales } = getCustomerSupportStaff(c)
              return (
                <Tr key={c._id} index={i} className={selected ? 'bg-rev/5' : ''}>
                  {selectionEnabled && (
                    <Td className="w-10">
                      <SelectionCheckbox
                        checked={selected}
                        disabled={loading}
                        onChange={() => toggleOne(c._id)}
                        aria-label={`Chọn khách hàng ${c.fullName}`}
                      />
                    </Td>
                  )}
                  <Td>
                    <AvatarCell
                      name={c.fullName}
                      to={`/customers/${c._id}`}
                      subtitle={
                        isBusiness && c.representativeName
                          ? `ĐD: ${c.representativeName}${
                              c.representativePhone ? ` · ${c.representativePhone}` : ''
                            }`
                          : undefined
                      }
                    />
                  </Td>
                  <Td>
                    <div className="space-y-1">
                      <Badge tone={isBusiness ? 'brand' : 'neutral'}>
                        {isBusiness ? 'Doanh nghiệp' : 'Cá nhân'}
                      </Badge>
                      <div className="text-xs text-mist-300 tabular-nums">
                        <span className="text-mist-400">
                          {isBusiness ? 'MST:' : 'CCCD:'}
                        </span>{' '}
                        {taxOrId}
                      </div>
                    </div>
                  </Td>
                  <Td>
                    <ContactCell phone={c.phone} email={c.email} />
                  </Td>
                  <Td>
                    {pm || sales ? (
                      <div className="space-y-0.5 text-xs text-mist-300">
                        <div>PM: {pm?.displayName ?? '—'}</div>
                        <div>KD: {sales?.displayName ?? '—'}</div>
                      </div>
                    ) : (
                      <span className="text-xs text-mist-400">Chưa gán</span>
                    )}
                  </Td>
                  <Td align="right">
                    <RowActions>
                      <RowButton kind="detail" to={`/customers/${c._id}`}>
                        Chi tiết
                      </RowButton>
                      {canEdit && onEdit && (
                        <RowButton kind="edit" onClick={() => onEdit(c)}>
                          Sửa
                        </RowButton>
                      )}
                      {canDelete && onDelete && (
                        <RowButton
                          kind="danger"
                          disabled={loading}
                          onClick={() => onDelete(c)}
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
    </div>
  )
}