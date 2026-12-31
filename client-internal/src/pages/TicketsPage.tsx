import { Plus as IconPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Reveal } from '../components/Animation/Reveal'
import { TicketCreateModal } from '../components/Ticket/TicketCreateModal'
import { TicketTable } from '../components/Ticket/TicketTable'
import { ListToolbar } from '../components/ui/ListToolbar'
import { PaginationBar } from '../components/ui/PaginationBar'
import { usePagedListState } from '../hooks/usePagedListState'
import { usePermissions } from '../hooks/usePermissions'
import { useMobileCreateAction } from '../hooks/useMobileCreateAction'
import { useTicketStore } from '../stores/useTicketStore'
import { DEFAULT_PAGE_SIZE } from '../types/pagination'

export function TicketsPage() {
  const navigate = useNavigate()
  const { canCreateTickets } = usePermissions()
  const { paginatedTickets, pagination, listLoading, error, fetchTicketsPage } = useTicketStore()
  const { page, setPage, query, setQuery, debouncedQuery, submitSearch } = usePagedListState()

  const [statusFilter, setStatusFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState('all')
  const [creatorFilter, setCreatorFilter] = useState('all')
  const [showCreate, setShowCreate] = useState(false)

  useMobileCreateAction(
    canCreateTickets ? 'Tạo ticket hộ khách' : null,
    canCreateTickets ? () => setShowCreate(true) : null
  )

  useEffect(() => {
    void fetchTicketsPage({
      page,
      pageSize: DEFAULT_PAGE_SIZE,
      ...(debouncedQuery ? { q: debouncedQuery } : {}),
      ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
      ...(typeFilter !== 'all' ? { type: typeFilter } : {}),
      ...(creatorFilter !== 'all' ? { createdByType: creatorFilter } : {}),
    })
  }, [page, debouncedQuery, statusFilter, typeFilter, creatorFilter, fetchTicketsPage])

  const hasFilter = Boolean(
    debouncedQuery || statusFilter !== 'all' || typeFilter !== 'all' || creatorFilter !== 'all'
  )

  return (
    <div className="min-w-0 space-y-5">
      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      <Reveal delay={40}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <ListToolbar
              query={query}
              onQueryChange={setQuery}
              onSubmit={submitSearch}
              placeholder="Mã ticket, tiêu đề, tên khách hàng..."
            >
              <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
                Trạng thái
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value)
                    setPage(1)
                  }}
                  className="field h-10"
                >
                  <option value="all">Tất cả</option>
                  <option value="active">Đang xử lý</option>
                  <option value="OPEN">Mới tạo</option>
                  <option value="IN_REVIEW">Đang xem xét</option>
                  <option value="NEEDS_INFO">Chờ khách bổ sung</option>
                  <option value="APPROVED">Đã duyệt</option>
                  <option value="DONE">Hoàn thành</option>
                  <option value="REJECTED">Từ chối</option>
                  <option value="CANCELLED">Đã hủy / rút</option>
                </select>
              </label>
              <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
                Loại yêu cầu
                <select
                  value={typeFilter}
                  onChange={(e) => {
                    setTypeFilter(e.target.value)
                    setPage(1)
                  }}
                  className="field h-10"
                >
                  <option value="all">Tất cả</option>
                  <option value="PROFILE_CHANGE">Đổi thông tin KH</option>
                  <option value="OTHER">Hỗ trợ khác</option>
                  <option value="PROJECT_CREATE">Tạo dự án mới</option>
                  <option value="PROJECT_CANCEL">Hủy dự án</option>
                  <option value="SERVICE_ADD">Thêm gói dịch vụ</option>
                  <option value="SERVICE_RENEW">Gia hạn gói</option>
                  <option value="SERVICE_CANCEL">Hủy gói</option>
                  <option value="INVOICE_PAYMENT">Thanh toán hóa đơn</option>
                </select>
              </label>
              <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
                Người tạo
                <select
                  value={creatorFilter}
                  onChange={(e) => {
                    setCreatorFilter(e.target.value)
                    setPage(1)
                  }}
                  className="field h-10"
                >
                  <option value="all">Tất cả</option>
                  <option value="customer">Khách tự gửi</option>
                  <option value="user">Nhân viên tạo hộ</option>
                </select>
              </label>
            </ListToolbar>
          </div>
          {canCreateTickets && (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="hidden gap-1.5 btn btn-soft h-10 shrink-0 px-4 py-2 text-sm md:inline-flex"
            >
              <IconPlus className="size-4 shrink-0" aria-hidden />
              <span className="max-sm:sr-only">Tạo ticket hộ khách</span>
            </button>
          )}
        </div>
      </Reveal>

      <Reveal delay={80}>
        <div className="space-y-4">
          <TicketTable
            tickets={paginatedTickets}
            loading={listLoading}
            startIndex={(pagination.page - 1) * pagination.pageSize + 1}
            emptyMessage={
              !hasFilter
                ? 'Chưa có ticket nào.'
                : 'Không tìm thấy ticket phù hợp với điều kiện lọc.'
            }
          />
          <PaginationBar
            pagination={pagination}
            loading={listLoading}
            itemLabel="ticket"
            onPageChange={setPage}
          />
        </div>
      </Reveal>

      {showCreate && (
        <TicketCreateModal
          onClose={() => setShowCreate(false)}
          onCreated={(ticketId) => navigate(`/tickets/${ticketId}`)}
        />
      )}
    </div>
  )
}

export default TicketsPage
