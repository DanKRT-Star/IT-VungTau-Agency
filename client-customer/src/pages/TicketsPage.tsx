import { Eye, Layers, MessageSquarePlus, Search, UserCog } from 'lucide-react'
import { useEffect, useState, type CSSProperties } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Reveal } from '../components/Reveal'
import { ProfileChangeModal } from '../components/Ticket/ProfileChangeModal'
import { ServiceTicketRequestModal } from '../components/Ticket/ServiceTicketRequestModal'
import { SupportTicketModal } from '../components/Ticket/SupportTicketModal'
import { TicketStatusBadge, TicketTypeBadge } from '../components/Ticket/TicketStatusBadge'
import { portalTicketService } from '../services/portalTicketService'
import { usePortalAuthStore } from '../stores/usePortalAuthStore'
import type { PaginationMeta, PortalTicket } from '../types/ticket'
import { getApiErrorMessage } from '../utils/apiError'
import { formatDate } from '../utils/format'

export function TicketsPage() {
  const navigate = useNavigate()
  const customer = usePortalAuthStore((s) => s.customer)

  const [tickets, setTickets] = useState<PortalTicket[]>([])
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 20,
    total: 0,
    totalPages: 1,
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [submittedQuery, setSubmittedQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState('all')
  const [page, setPage] = useState(1)

  const [showProfileModal, setShowProfileModal] = useState(false)
  const [showSupportModal, setShowSupportModal] = useState(false)
  const [showServiceModal, setShowServiceModal] = useState(false)

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoading(true)
      setError(null)
      try {
        const res = await portalTicketService.fetchTickets({
          page,
          pageSize: 20,
          ...(submittedQuery ? { q: submittedQuery } : {}),
          ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
          ...(typeFilter !== 'all' ? { type: typeFilter } : {}),
        })
        if (!active) return
        setTickets(res.data)
        if (res.pagination) setPagination(res.pagination)
      } catch (err) {
        if (!active) return
        setError(getApiErrorMessage(err, 'Không tải được danh sách yêu cầu'))
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [page, submittedQuery, statusFilter, typeFilter])

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    setPage(1)
    setSubmittedQuery(query.trim())
  }

  return (
    <div className="space-y-5">
      <Reveal>
        <div className="surface flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-semibold text-fg">Yêu cầu &amp; Ticket hỗ trợ</h1>
          <p className="mt-1 text-sm text-fg-muted">
            Gửi yêu cầu thay đổi thông tin tài khoản hoặc trao đổi hỗ trợ cùng đội ngũ phụ trách.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowServiceModal(true)}
            className="btn btn-ghost"
          >
            <Layers className="size-4 shrink-0" aria-hidden />
            <span>Yêu cầu dịch vụ / dự án</span>
          </button>
          {customer && (
            <button
              type="button"
              onClick={() => setShowProfileModal(true)}
              className="btn btn-ghost"
            >
              <UserCog className="size-4 shrink-0" aria-hidden />
              <span>Yêu cầu đổi thông tin</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowSupportModal(true)}
            className="btn btn-primary"
          >
            <MessageSquarePlus className="size-4 shrink-0" aria-hidden />
            <span>Gửi yêu cầu mới</span>
          </button>
        </div>
        </div>
      </Reveal>

      <Reveal delay={60}>
        <div className="surface p-4">
        <form onSubmit={handleSearch} className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-muted"
              aria-hidden
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm theo mã ticket hoặc tiêu đề..."
              aria-label="Tìm theo mã ticket hoặc tiêu đề"
              className="field pl-9"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value)
              setPage(1)
            }}
            className="field sm:w-44"
            aria-label="Lọc theo trạng thái"
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="OPEN">Đã tiếp nhận</option>
            <option value="IN_REVIEW">Đang xử lý</option>
            <option value="NEEDS_INFO">Cần bạn bổ sung</option>
            <option value="APPROVED">Đã duyệt</option>
            <option value="DONE">Hoàn thành</option>
            <option value="REJECTED">Từ chối</option>
            <option value="CANCELLED">Đã rút</option>
          </select>
          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value)
              setPage(1)
            }}
            className="field sm:w-48"
            aria-label="Lọc theo loại yêu cầu"
          >
            <option value="all">Tất cả loại</option>
            <option value="PROFILE_CHANGE">Đổi thông tin cá nhân</option>
            <option value="PROJECT_CREATE">Tạo dự án mới</option>
            <option value="PROJECT_CANCEL">Yêu cầu hủy dự án</option>
            <option value="SERVICE_ADD">Thêm gói dịch vụ</option>
            <option value="SERVICE_RENEW">Gia hạn gói dịch vụ</option>
            <option value="SERVICE_CANCEL">Hủy gói dịch vụ</option>
            <option value="INVOICE_PAYMENT">Thanh toán hóa đơn</option>
            <option value="OTHER">Yêu cầu hỗ trợ</option>
          </select>
          <button type="submit" className="btn btn-primary">
            Tìm kiếm
          </button>
        </form>
        </div>
      </Reveal>

      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-3" role="status" aria-label="Đang tải danh sách yêu cầu">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="surface flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
            >
              <div className="flex-1 space-y-2">
                <div className="flex gap-2">
                  <div className="shimmer h-4 w-24 rounded" />
                  <div className="shimmer h-4 w-20 rounded-full" />
                  <div className="shimmer h-4 w-20 rounded-full" />
                </div>
                <div className="shimmer h-5 w-60 rounded" />
                <div className="shimmer h-3.5 w-48 rounded" />
              </div>
              <div className="shimmer h-8 w-28 shrink-0 rounded-lg" />
            </div>
          ))}
        </div>
      ) : tickets.length === 0 ? (
        <div className="surface p-10 text-center">
          <p className="text-sm text-fg-muted">Bạn chưa có yêu cầu nào.</p>
        </div>
      ) : (
        <Reveal delay={100}>
          <div className="space-y-3">
          {tickets.map((ticket, idx) => (
            <div
              key={ticket._id}
              style={{ '--i': Math.min(idx, 10) } as CSSProperties}
              className="surface row-in flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-fg-muted">{ticket.ticketNumber}</span>
                  <TicketTypeBadge type={ticket.type} />
                  <TicketStatusBadge status={ticket.status} />
                </div>
                <h2 className="truncate text-base font-semibold text-fg">{ticket.title}</h2>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-muted">
                  <span>
                    Người tạo: <strong className="text-fg-soft">{ticket.createdBy.displayName}</strong>
                  </span>
                  {ticket.project && <span>Dự án: {ticket.project.projectName}</span>}
                  <span>Cập nhật: {formatDate(ticket.lastActivityAt || ticket.createdAt)}</span>
                </div>
              </div>

              <div className="shrink-0">
                <Link to={`/tickets/${ticket._id}`} className="btn btn-ghost">
                  <Eye className="size-4 shrink-0" aria-hidden />
                  <span>Xem chi tiết</span>
                </Link>
              </div>
            </div>
          ))}

          {pagination.totalPages > 1 && (
            <div className="flex items-center justify-end gap-2 pt-2 text-xs">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="btn btn-ghost"
              >
                Trang trước
              </button>
              <span className="text-fg-muted">
                Trang {pagination.page}/{pagination.totalPages}
              </span>
              <button
                type="button"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="btn btn-ghost"
              >
                Trang sau
              </button>
            </div>
          )}
          </div>
        </Reveal>
      )}

      {showProfileModal && customer && (
        <ProfileChangeModal
          customer={customer}
          onClose={() => setShowProfileModal(false)}
          onSaved={(created) => {
            setShowProfileModal(false)
            navigate(`/tickets/${created._id}`)
          }}
        />
      )}

      {showSupportModal && (
        <SupportTicketModal
          onClose={() => setShowSupportModal(false)}
          onCreated={(created) => {
            setShowSupportModal(false)
            navigate(`/tickets/${created._id}`)
          }}
        />
      )}

      {showServiceModal && (
        <ServiceTicketRequestModal
          onClose={() => setShowServiceModal(false)}
          onCreated={(created) => {
            setShowServiceModal(false)
            navigate(`/tickets/${created._id}`)
          }}
        />
      )}
    </div>
  )
}

export default TicketsPage
