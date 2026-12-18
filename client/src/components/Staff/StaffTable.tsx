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
  sales: 'Sale'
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
    <>
      {/* Mobile Card View */}
      <div className="space-y-3 md:hidden">
        {!token ? (
          <div className="rounded-xl border border-mist-800/80 bg-mist-900/40 p-4 text-sm text-mist-400">
            Phiên đăng nhập không hợp lệ.
          </div>
        ) : loading ? (
          <div className="rounded-xl p-4 text-sm text-mist-400">
            Đang tải danh sách nhân sự...
          </div>
        ) : staff.length === 0 ? (
          <div className="rounded-xl  p-4 text-sm text-mist-400">
            Không tìm thấy nhân sự phù hợp với tìm kiếm.
          </div>
        ) : (
          staff.map((user) => (
            <div
              key={user._id}
              className="space-y-2.5 rounded-xl surface p-3.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p
                    className={`truncate font-medium ${
                      user.isActive ? 'text-mist-100' : 'text-mist-400'
                    }`}
                  >
                    {user.displayName}
                  </p>
                  <p className="mt-0.5 text-xs text-mist-400">
                    {ROLE_LABELS[user.role]}
                    {user.phone ? ` · ${user.phone}` : ''}
                  </p>
                </div>
                <Badge tone={user.isActive ? 'success' : 'neutral'}>
                  {user.isActive ? 'Hoạt động' : 'Đã khoá'}
                </Badge>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-mist-800/60 pt-2.5">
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
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop Table View */}
      <div className="hidden md:block">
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
      </div>
    </>
  )
}