import { useMemo, useState } from 'react'
import { Badge } from '../ui/Badge' // chỉnh lại đường dẫn import cho khớp project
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
import { ListToolbar } from '../ui/ListToolbar'
import type { Customer } from '../../types/customer'
import type { Project, ProjectStatus } from '../../types/project'

type RoleFilter = 'all' | 'lead' | 'support'

interface StaffAssignmentsSectionProps {
  staffId: string
  projects: Project[]
  customers: Customer[]
  loading?: boolean
}

const getId = (val: unknown): string | null => {
  if (!val) return null
  if (typeof val === 'string') return val
  if (typeof val === 'object' && '_id' in val && typeof val._id === 'string') return val._id
  return null
}

const PROJECT_STATUS_META: Record<
  ProjectStatus,
  { label: string; tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger' }
> = {
  DRAFT: { label: 'Chờ thanh toán', tone: 'warning' },
  ACTIVE: { label: 'Đang chạy', tone: 'info' },
  PAUSED: { label: 'Tạm dừng', tone: 'warning' },
  COMPLETED: { label: 'Hoàn thành', tone: 'success' },
  CANCELLED: { label: 'Đã hủy', tone: 'danger' },
}

const PROJECT_COLUMNS: TableColumn[] = [
  { label: 'Dự án' },
  { label: 'Khách hàng' },
  { label: 'Vai trò' },
  { label: 'Trạng thái' },
  { label: 'Thao tác', align: 'right' },
]

export function StaffAssignmentsSection({
  staffId,
  projects,
  customers,
  loading = false,
}: StaffAssignmentsSectionProps) {
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all')
  const [keyword, setKeyword] = useState('')

  const customerMap = useMemo(() => {
    const map = new Map<string, Customer>()
    for (const c of customers) map.set(c._id, c)
    return map
  }, [customers])

  const assignedProjects = useMemo(() => {
    return projects
      .map((project) => {
        const isLead = getId(project.leadId) === staffId
        const isMember = Boolean(
          project.members?.some((m) => {
            const member = m as { userId?: string; _id?: string }
            return member.userId === staffId || member._id === staffId
          })
        )
        if (!isLead && !isMember) return null

        const customerId = getId(project.customerId)
        const customerObj =
          typeof project.customerId === 'object' && project.customerId !== null
            ? (project.customerId as Customer)
            : customerId
              ? customerMap.get(customerId)
              : undefined

        return {
          project,
          isLead,
          isMember,
          customerId,
          customerName: customerObj?.fullName ?? 'Khách hàng chưa rõ',
        }
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
  }, [customerMap, projects, staffId])

  const filteredProjects = useMemo(() => {
    const q = keyword.trim().toLowerCase()
    return assignedProjects.filter(({ project, customerName, isLead, isMember }) => {
      if (roleFilter === 'lead' && !isLead) return false
      if (roleFilter === 'support' && !isMember) return false
      if (!q) return true
      return (
        project.projectName.toLowerCase().includes(q) ||
        customerName.toLowerCase().includes(q)
      )
    })
  }, [assignedProjects, keyword, roleFilter])

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-base font-semibold">Dự án phụ trách</h2>
        <p className="text-sm text-fg-muted">
          {filteredProjects.length} / {assignedProjects.length} dự án (Lead hoặc hỗ trợ)
        </p>
      </div>

      <ListToolbar
        query={keyword}
        onQueryChange={setKeyword}
        placeholder="Tìm theo tên dự án hoặc khách hàng..."
      >
        <div className="flex items-center gap-2">
          {(['all', 'lead', 'support'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setRoleFilter(tab)}
              className={`btn h-10 ${roleFilter === tab ? 'btn-primary' : 'btn-ghost'}`}
            >
              {tab === 'all' ? 'Tất cả' : tab === 'lead' ? 'Làm Lead' : 'Hỗ trợ'}
            </button>
          ))}
        </div>
      </ListToolbar>

      <DataTable columns={PROJECT_COLUMNS} minWidth="min-w-180">
        {loading && filteredProjects.length === 0 ? (
          <TableLoadingRow colSpan={PROJECT_COLUMNS.length} label="Đang tải dự án..." />
        ) : filteredProjects.length === 0 ? (
          <TableEmptyRow colSpan={PROJECT_COLUMNS.length}>
            Chưa có dự án nào phù hợp bộ lọc.
          </TableEmptyRow>
        ) : (
          filteredProjects.map(({ project, customerId, customerName, isLead, isMember }, index) => {
            const statusMeta = PROJECT_STATUS_META[project.status]
            return (
              <Tr key={project._id} index={index}>
                <Td>
                  <AvatarCell name={project.projectName} to={`/projects/${project._id}`} />
                </Td>
                <Td>
                  {customerId ? (
                    <AvatarCell name={customerName} to={`/customers/${customerId}`} />
                  ) : (
                    <span className="text-fg-soft">{customerName}</span>
                  )}
                </Td>
                <Td>
                  <div className="flex flex-wrap gap-1.5">
                    {isLead && <Badge size="sm" tone="info">Lead</Badge>}
                    {isMember && <Badge size="sm" tone="neutral">Hỗ trợ</Badge>}
                  </div>
                </Td>
                <Td>
                  <Badge size="sm" tone={statusMeta?.tone ?? 'neutral'}>
                    {statusMeta?.label ?? project.status}
                  </Badge>
                </Td>
                <Td align="right">
                  <RowActions>
                    <RowButton kind="detail" to={`/projects/${project._id}`}>
                      Chi tiết
                    </RowButton>
                  </RowActions>
                </Td>
              </Tr>
            )
          })
        )}
      </DataTable>
    </section>
  )
}