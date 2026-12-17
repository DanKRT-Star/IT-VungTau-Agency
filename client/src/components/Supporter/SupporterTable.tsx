import { useState } from 'react'
import { usePermissions } from '../../hooks/usePermissions'
import { useVendorStore } from '../../stores/useVendorStore'
import { SupporterEditModal } from './SupporterEditModal'
import type { Supporter, Vendor } from '../../types/vendor'
import { Badge } from '../ui/Badge'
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
} from '../ui/DataTable'

const getSupporterId = (v: Vendor) =>
  typeof v.supporterId === 'object' && v.supporterId !== null
    ? v.supporterId._id
    : v.supporterId

const COLUMNS = [
  { label: 'Họ tên' },
  { label: 'Phương thức liên lạc' },
  { label: 'Phụ trách NCC' },
  { label: 'Ghi chú' },
  { label: 'Thao tác' },
]

export function SupporterTable({
  supporters,
  emptyMessage,
  loading: listLoading,
}: {
  supporters: Supporter[]
  emptyMessage: string
  loading?: boolean
}) {
  const { vendors, deleteSupporter, loading: storeLoading } = useVendorStore()
  const loading = listLoading ?? storeLoading
  const { canDelete } = usePermissions()
  const [editingSupporter, setEditingSupporter] = useState<Supporter | null>(null)

  const getManagedVendors = (s: Supporter) =>
    s.vendors ?? vendors.filter((v) => getSupporterId(v) === s._id)

  const handleDelete = (s: Supporter) => {
    if (window.confirm(`Xóa người hỗ trợ "${s.fullName}"?`)) {
      deleteSupporter(s._id)
    }
  }

  return (
    <>
      {/* Mobile Card View */}
      <div className="space-y-3 md:hidden">
        {supporters.length === 0 ? (
          <div className="rounded-xl p-4 text-sm text-mist-400">
            {loading ? 'Đang tải người hỗ trợ...' : emptyMessage}
          </div>
        ) : (
          supporters.map((s) => {
            const managed = getManagedVendors(s)
            return (
              <div
                key={s._id}
                className="space-y-2.5 rounded-xl surface p-3.5"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-mist-100">{s.fullName}</p>
                  <p className="mt-0.5 text-xs text-mist-400 tabular-nums">
                    {s.phone || 'Chưa có SĐT'}
                  </p>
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
                  <RowButton kind="edit" onClick={() => setEditingSupporter(s)}>
                    Sửa
                  </RowButton>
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
        <DataTable columns={COLUMNS}>
          {supporters.length === 0 ? (
            loading ? (
              <TableLoadingRow colSpan={5} label="Đang tải người hỗ trợ" />
            ) : (
              <TableEmptyRow colSpan={5}>{emptyMessage}</TableEmptyRow>
            )
          ) : (
            supporters.map((s, i) => {
              const managed = getManagedVendors(s)
              return (
                <Tr key={s._id} index={i}>
                  <Td>
                    <AvatarCell name={s.fullName} />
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
                      <RowButton kind="edit" onClick={() => setEditingSupporter(s)}>
                        Sửa
                      </RowButton>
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
    </>
  )
}