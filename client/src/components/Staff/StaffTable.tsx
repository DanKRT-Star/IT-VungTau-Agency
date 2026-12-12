import type { StaffAccount } from '../../types/auth'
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

const ROLE_LABELS = {
  pm: 'Project Manager',
  dev: 'Developer',
}

const COLUMNS = [
  { label: 'Nhân sự' },
  { label: 'Phương thức liên lạc' },
  { label: 'Vai trò' },
  { label: 'Trạng thái' },
  { label: 'Thao tác', align: 'left' as const },
]

interface StaffTableProps {
  staff: StaffAccount[]
  token: string | null
  loading: boolean
  saving: boolean
  busyUserId: string | null
  onEdit: (user: StaffAccount) => void
  onDeactivate: (user: StaffAccount) => void
  onActivate: (user: StaffAccount) => void
}

export function StaffTable({
  staff,
  token,
  loading,
  saving,
  busyUserId,
  onEdit,
  onDeactivate,
  onActivate,
}: StaffTableProps) {
  return (
    <DataTable columns={COLUMNS}>
      {!token ? (
        <TableEmptyRow colSpan={5}>Phiên đăng nhập không hợp lệ.</TableEmptyRow>
      ) : loading ? (
        <TableLoadingRow colSpan={5} label="Đang tải danh sách nhân sự" />
      ) : staff.length === 0 ? (
        <TableEmptyRow colSpan={5}>Không tìm thấy nhân sự phù hợp với tìm kiếm.</TableEmptyRow>
      ) : (
        staff.map((user, i) => (
          <Tr key={user._id} index={i}>
            <Td>
              <AvatarCell
                name={user.displayName}
                to={`/staff/${user._id}`}
                subtitle={`@${user.username}`}
                muted={!user.isActive}
              />
            </Td>
            <Td>
              <ContactCell phone={user.phone} email={user.email} />
            </Td>
            <Td className="text-mist-300">{ROLE_LABELS[user.role]}</Td>
            <Td>
              <Badge tone={user.isActive ? 'success' : 'neutral'}>
                {user.isActive ? 'Đang hoạt động' : 'Đã khoá'}
              </Badge>
            </Td>
            <Td align="left">
              <RowActions>
                <RowButton kind="detail" to={`/staff/${user._id}`}>
                  Chi tiết
                </RowButton>
                <RowButton kind="edit" onClick={() => onEdit(user)}>
                  Sửa
                </RowButton>
                {user.isActive ? (
                  <RowButton
                    kind="danger"
                    disabled={busyUserId === user._id}
                    onClick={() => onDeactivate(user)}
                  >
                    {busyUserId === user._id ? 'Đang xử lý...' : 'Khoá'}
                  </RowButton>
                ) : (
                  <RowButton kind="success" disabled={saving} onClick={() => onActivate(user)}>
                    Mở
                  </RowButton>
                )}
              </RowActions>
            </Td>
          </Tr>
        ))
      )}
    </DataTable>
  )
}