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
  { label: 'Thao tác'},
]

export function VendorTable({
  vendors,
  emptyMessage,
}: {
  vendors: Vendor[]
  emptyMessage: string
}) {
  const { loading } = useVendorStore()

  return (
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
                </RowActions>
              </Td>
            </Tr>
          )
        })
      )}
    </DataTable>
  )
}