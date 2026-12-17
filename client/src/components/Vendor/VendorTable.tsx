import { usePermissions } from '../../hooks/usePermissions'
import { useVendorStore } from '../../stores/useVendorStore'
import type { Vendor } from '../../types/vendor'
import {
  AvatarCell,
  DataTable,
  RowActions,
  RowButton,
  TableEmptyRow,
  TableLoadingRow,
  Td,
  Tr,
} from '../ui/DataTable'

const COLUMNS = [
  { label: 'Tên NCC' },
  { label: 'Mã số thuế' },
  { label: 'Người hỗ trợ phụ trách' },
  { label: 'Địa chỉ' },
  { label: 'Thao tác' },
]

export function VendorTable({
  vendors,
  emptyMessage,
  loading: listLoading,
}: {
  vendors: Vendor[]
  emptyMessage: string
  loading?: boolean
}) {
  const { loading: storeLoading, deleteVendor } = useVendorStore()
  const loading = listLoading ?? storeLoading
  const { canDelete } = usePermissions()

  const handleDelete = (v: Vendor) => {
    if (window.confirm(`Xóa nhà cung cấp "${v.name}"?`)) {
      void deleteVendor(v._id)
    }
  }

  return (
    <>
      {/* Mobile Card View */}
      <div className="space-y-3 md:hidden">
        {vendors.length === 0 ? (
          <div className="rounded-xl p-4 text-sm text-mist-400">
            {loading ? 'Đang tải nhà cung cấp...' : emptyMessage}
          </div>
        ) : (
          vendors.map((v) => {
            const supporter =
              typeof v.supporterId === 'object' && v.supporterId !== null ? v.supporterId : null

            return (
              <div
                key={v._id}
                className="space-y-2.5 surface rounded-xl p-3.5"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-mist-100">{v.name}</p>
                  <p className="mt-0.5 truncate text-xs text-mist-400">
                    {supporter
                      ? `Hỗ trợ: ${supporter.fullName} (${supporter.phone})`
                      : 'Chưa gán người hỗ trợ'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-mist-800/60 pt-2.5">
                  <RowButton kind="detail" to={`/vendors/${v._id}`}>
                    Chi tiết
                  </RowButton>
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
        <DataTable columns={COLUMNS}>
          {vendors.length === 0 ? (
            loading ? (
              <TableLoadingRow colSpan={5} label="Đang tải nhà cung cấp" />
            ) : (
              <TableEmptyRow colSpan={5}>{emptyMessage}</TableEmptyRow>
            )
          ) : (
            vendors.map((v, i) => {
              const supporter =
                typeof v.supporterId === 'object' && v.supporterId !== null ? v.supporterId : null

              return (
                <Tr key={v._id} index={i}>
                  <Td>
                    <AvatarCell name={v.name} to={`/vendors/${v._id}`} />
                  </Td>
                  <Td className="text-mist-300 tabular-nums">{v.taxCode || '-'}</Td>
                  <Td>
                    {supporter ? (
                      <span className="text-mist-300">
                        {supporter.fullName}{' '}
                        <span className="text-mist-400 tabular-nums">({supporter.phone})</span>
                      </span>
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
    </>
  )
}
