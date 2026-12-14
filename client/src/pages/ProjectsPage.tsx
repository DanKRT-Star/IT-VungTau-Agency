import { useEffect, useState } from 'react'
import { usePermissions } from '../hooks/usePermissions'
import { useProjectStore } from '../stores/useProjectStore'
import { useCustomerStore } from '../stores/useCustomerStore'
import { useServiceStore } from '../stores/useServiceStore'
import { useVendorStore } from '../stores/useVendorStore'
import { ProjectTable } from '../components/Project/ProjectTable'
import { ProjectCreateModal } from '../components/Project/ProjectCreateModal'
import { Reveal } from '../components/Animation/Reveal'
import { ListToolbar } from '../components/ui/ListToolbar'
import { PROJECT_STATUS } from '../utils/serviceItem'
import { matchesSearch } from '../utils/search'

export function ProjectsPage() {
  const {
    projects,
    reminderLoading,
    lastReminderMessage,
    error,
    fetchProjects,
    runExpirationReminders,
  } = useProjectStore()
  const { canCreateProject: canCreate, canRunReminders } = usePermissions()
  const { fetchCustomers } = useCustomerStore()
  const { fetchServices } = useServiceStore()
  const { fetchVendorsAndSupporters } = useVendorStore()

  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  useEffect(() => {
    fetchProjects()
    // Dữ liệu phục vụ form tạo dự án; thành viên (dev) không cần và có thể không có quyền
    if (!canCreate) return
    fetchCustomers()
    fetchServices()
    fetchVendorsAndSupporters()
  }, [canCreate, fetchProjects, fetchCustomers, fetchServices, fetchVendorsAndSupporters])

  const visibleProjects = projects.filter((project) => {
    if (statusFilter && project.status !== statusFilter) return false
    const customerName =
      typeof project.customerId === 'object' && project.customerId
        ? project.customerId.fullName
        : project.customerId
    return matchesSearch(
      query,
      project.projectName,
      customerName,
      ...project.serviceItems.flatMap((item) => [
        item.packageName,
        typeof item.serviceId === 'object' ? item.serviceId.name : item.serviceId,
      ])
    )
  })

  return (
    <div className="space-y-5">
      {(canCreate || canRunReminders) && (
        <div className="flex flex-wrap items-center gap-2">
          {canCreate && (
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="btn btn-soft px-4 text-sm"
            >
              + Tạo dự án mới
            </button>
          )}

          {canRunReminders && (
            <button
              type="button"
              disabled={reminderLoading}
              onClick={() => runExpirationReminders()}
              className="btn btn-warning px-4 text-sm"
            >
              {reminderLoading ? 'Đang quét...' : 'Chạy quét dự án'}
            </button>
          )}
        </div>
      )}

      {lastReminderMessage && (
        <div
          role="status"
          className="alert-warning"
        >
          {lastReminderMessage}
        </div>
      )}

      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      <Reveal>
        <ListToolbar
          query={query}
          onQueryChange={setQuery}
          placeholder="Tên dự án, khách hàng, dịch vụ..."
        >
          <label className="grid gap-1.5 text-xs font-medium text-mist-300">
            Trạng thái
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="field h-10 min-w-44"
            >
              <option value="">Tất cả trạng thái</option>
              {Object.entries(PROJECT_STATUS).map(([status, value]) => (
                <option key={status} value={status}>
                  {value.label}
                </option>
              ))}
            </select>
          </label>
        </ListToolbar>
      </Reveal>

      <Reveal>
        <ProjectTable
          projects={visibleProjects}
          emptyMessage={
            projects.length === 0
              ? 'Chưa có dự án nào.'
              : 'Không tìm thấy dự án phù hợp với tìm kiếm hoặc bộ lọc.'
          }
        />
      </Reveal>

      {canCreate && isCreateOpen && (
        <ProjectCreateModal onClose={() => setIsCreateOpen(false)} />
      )}
    </div>
  )
}