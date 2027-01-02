import { Plus as IconPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { usePermissions } from '../hooks/usePermissions'
import { useMobileCreateAction } from '../hooks/useMobileCreateAction'
import { usePagedListState } from '../hooks/usePagedListState'
import { useProjectStore } from '../stores/useProjectStore'
import { useCustomerStore } from '../stores/useCustomerStore'
import { useServiceStore } from '../stores/useServiceStore'
import { useVendorStore } from '../stores/useVendorStore'
import { ProjectTable } from '../components/Project/ProjectTable'
import { ProjectCreateModal } from '../components/Project/ProjectCreateModal'
import { Reveal } from '../components/Animation/Reveal'
import { ListToolbar } from '../components/ui/ListToolbar'
import { PaginationBar } from '../components/ui/PaginationBar'
import { DEFAULT_PAGE_SIZE } from '../types/pagination'
import { PROJECT_STATUS } from '../utils/serviceItem'

export function ProjectsPage() {
  const {
    paginatedProjects: projects,
    pagination,
    listLoading,
    reminderLoading,
    lastReminderMessage,
    error,
    fetchProjectsPage,
    runExpirationReminders,
  } = useProjectStore()
  const {
    canCreateProject: canCreate,
    canRunReminders,
    canViewCustomers,
    canViewServices,
    canViewVendors,
    canViewSupporters,
  } = usePermissions()
  const { fetchCustomers } = useCustomerStore()
  const { fetchServices } = useServiceStore()
  const { fetchVendorsAndSupporters } = useVendorStore()

  const [searchParams, setSearchParams] = useSearchParams()
  const urlTicketId = searchParams.get('ticketId') || undefined
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [catalogReady, setCatalogReady] = useState(false)
  const [dismissedUrlTicketId, setDismissedUrlTicketId] = useState<string | null>(null)

  useMobileCreateAction(
    canCreate ? 'Tạo dự án mới' : null,
    canCreate ? () => setIsCreateOpen(true) : null
  )
  const { page, setPage, query, setQuery, debouncedQuery, submitSearch } = usePagedListState()
  const [statusFilter, setStatusFilter] = useState('')

  useEffect(() => {
    void fetchProjectsPage({
      page,
      pageSize: DEFAULT_PAGE_SIZE,
      ...(debouncedQuery ? { q: debouncedQuery } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
    })
  }, [page, debouncedQuery, statusFilter, fetchProjectsPage])

  useEffect(() => {
    // Dữ liệu phục vụ form tạo dự án; chỉ tải nhóm mà người dùng có quyền xem để tránh lỗi 403 nền
    if (!canCreate) return
    let active = true
    const tasks: Promise<void>[] = []
    if (canViewCustomers) tasks.push(fetchCustomers())
    if (canViewServices) tasks.push(fetchServices())
    if (canViewVendors && canViewSupporters) tasks.push(fetchVendorsAndSupporters())
    Promise.all(tasks).finally(() => {
      if (active) setCatalogReady(true)
    })
    return () => {
      active = false
    }
  }, [
    canCreate,
    canViewCustomers,
    canViewServices,
    canViewVendors,
    canViewSupporters,
    fetchCustomers,
    fetchServices,
    fetchVendorsAndSupporters,
  ])

  const autoOpenFromUrl = Boolean(
    canCreate && catalogReady && urlTicketId && dismissedUrlTicketId !== urlTicketId
  )
  const showCreateModal = canCreate && (isCreateOpen || autoOpenFromUrl)
  const activeInitialTicketId = autoOpenFromUrl ? urlTicketId : undefined

  const closeCreateModal = () => {
    setIsCreateOpen(false)
    if (urlTicketId) setDismissedUrlTicketId(urlTicketId)
    if (searchParams.has('ticketId')) {
      const next = new URLSearchParams(searchParams)
      next.delete('ticketId')
      setSearchParams(next, { replace: true })
    }
  }

  const hasFilter = Boolean(debouncedQuery || statusFilter)

  return (
    <div className="space-y-5">
      {(canCreate || canRunReminders) && (
        <div className="flex flex-wrap items-center gap-2">
          {canCreate && (
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="hidden gap-1.5 btn btn-soft px-4 text-sm md:inline-flex" title={'Tạo dự án mới'}>
              <IconPlus className="size-4 shrink-0" aria-hidden />
              <span className="max-sm:sr-only">Tạo dự án mới</span>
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
          onSubmit={submitSearch}
          placeholder="Tên dự án, khách hàng, dịch vụ..."
        >
          <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
            Trạng thái
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value)
                setPage(1)
              }}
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
        <div className="space-y-4">
          <ProjectTable
            projects={projects}
            loading={listLoading}
            emptyMessage={
              !hasFilter
                ? 'Chưa có dự án nào.'
                : 'Không tìm thấy dự án phù hợp với tìm kiếm hoặc bộ lọc.'
            }
          />
          <PaginationBar
            pagination={pagination}
            loading={listLoading}
            itemLabel="dự án"
            onPageChange={setPage}
          />
        </div>
      </Reveal>

      {showCreateModal && (
        <ProjectCreateModal initialTicketId={activeInitialTicketId} onClose={closeCreateModal} />
      )}
    </div>
  )
}
