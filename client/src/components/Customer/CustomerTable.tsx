import type { Customer } from '../../types/customer'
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

const COLUMNS = [
  { label: 'Họ tên / Doanh nghiệp' },
  { label: 'Loại' },
  { label: 'CCCD / MST' },
  { label: 'Phương thức liên lạc' },
  { label: 'Thao tác' },
]

interface Props {
  customers: Customer[]
  loading: boolean
  emptyMessage: string
  canEdit?: boolean
  canDelete?: boolean
  onEdit?: (customer: Customer) => void
  onDelete?: (customer: Customer) => void
}

export function CustomerTable({
  customers,
  loading,
  emptyMessage,
  canEdit = false,
  canDelete = false,
  onEdit,
  onDelete,
}: Props) {
  return (
    <>
      {/* Mobile Card View */}
      <div className="space-y-3 md:hidden">
        {customers.length === 0 ? (
          <div className="rounded-xl p-4 text-sm text-mist-400">
            {loading ? 'Đang tải khách hàng...' : emptyMessage}
          </div>
        ) : (
          customers.map((c) => {
            const isBusiness = c.customerType === 'business'
            return (
              <div
                key={c._id}
                className="space-y-2.5 rounded-xl surface p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-mist-100">{c.fullName}</p>
                    <p className="mt-0.5 text-xs text-mist-400 tabular-nums">
                      {c.phone || 'Chưa có SĐT'}
                    </p>
                  </div>
                  <Badge tone={isBusiness ? 'brand' : 'neutral'}>
                    {isBusiness ? 'Doanh nghiệp' : 'Cá nhân'}
                  </Badge>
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
        <DataTable columns={COLUMNS}>
          {customers.length === 0 ? (
            loading ? (
              <TableLoadingRow colSpan={5} label="Đang tải khách hàng" />
            ) : (
              <TableEmptyRow colSpan={5}>{emptyMessage}</TableEmptyRow>
            )
          ) : (
            customers.map((c, i) => {
              const isBusiness = c.customerType === 'business'
              return (
                <Tr key={c._id} index={i}>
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
                    <Badge tone={isBusiness ? 'brand' : 'neutral'}>
                      {isBusiness ? 'Doanh nghiệp' : 'Cá nhân'}
                    </Badge>
                  </Td>
                  <Td className="text-mist-300 tabular-nums">
                    {(isBusiness ? c.taxCode : c.cccd) || '-'}
                  </Td>
                  <Td>
                    <ContactCell phone={c.phone} email={c.email} />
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
    </>
  )
}