import {
  ArrowRight,
  Calendar,
  Headphones,
  Layers,
  Mail,
  Package,
  Phone,
  Plus,
  Search,
  Star,
  UserCheck,
} from 'lucide-react'
import { useEffect, useState, type CSSProperties } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { CustomerGreetingCard } from '../components/CustomerGreetingCard'
import { Reveal } from '../components/Reveal'
import { PROJECT_STATUS_META } from '../components/Project/projectMeta'
import { StatusPill } from '../components/Project/StatusPill'
import { ServiceTicketRequestModal } from '../components/Ticket/ServiceTicketRequestModal'
import { portalService } from '../services/portalService'
import { usePortalAuthStore } from '../stores/usePortalAuthStore'
import type { PortalProject, PortalServicesSummary } from '../types/portal'
import { getApiErrorMessage } from '../utils/apiError'
import { formatDate, formatVND } from '../utils/format'

function ProjectSummaryCard({
  project,
  index,
}: {
  project: PortalProject
  index: number
}) {
  const meta = PROJECT_STATUS_META[project.status] ?? PROJECT_STATUS_META.ACTIVE
  const expiringCount = project.serviceItems.filter((i) => i.status === 'EXPIRING_SOON').length
  const expiredCount = project.serviceItems.filter((i) => i.status === 'EXPIRED').length
  const pendingCount = project.serviceItems.filter((i) => i.status === 'PENDING_PAYMENT').length
  const awaitingAcceptance = project.handover?.acceptanceStatus === 'AWAITING_ACCEPTANCE'
  const canReview =
    !project.review &&
    (project.status === 'COMPLETED' || project.handover?.acceptanceStatus === 'ACCEPTED')
  const progress = project.publicProgress
  const showProgress =
    Boolean(progress && progress.totalCards > 0) &&
    project.status !== 'DRAFT' &&
    project.status !== 'COMPLETED' &&
    project.status !== 'CANCELLED'

  return (
    <Link
      to={`/services/${project._id}`}
      style={{ '--i': Math.min(index, 10) } as CSSProperties}
      className="surface row-in group flex h-full min-w-0 flex-col justify-between gap-4 p-5 transition-all hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <div className="space-y-3">
        {/* Tên dự án & trạng thái */}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="min-w-0 flex-1 text-base font-semibold text-fg transition-colors wrap-break-word group-hover:text-primary">
            {project.projectName}
          </h2>
          <StatusPill label={meta.label} className={meta.className} />
        </div>

        {/* Badge cần chú ý */}
        {(awaitingAcceptance ||
          canReview ||
          project.review ||
          expiringCount > 0 ||
          expiredCount > 0 ||
          pendingCount > 0) && (
          <div className="flex flex-wrap gap-1.5">
            {awaitingAcceptance && (
              <StatusPill
                label="Chờ nghiệm thu"
                className="border-primary/35 bg-primary/12 text-primary"
              />
            )}
            {project.review ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning/10 px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-warning">
                <Star className="size-3 fill-warning" aria-hidden />
                {project.review.resultRating}/5
              </span>
            ) : canReview ? (
              <StatusPill
                label="Mời đánh giá"
                className="border-warning/30 bg-warning/10 text-warning"
              />
            ) : null}
            {expiringCount > 0 && (
              <StatusPill
                label={`${expiringCount} gói sắp hết hạn`}
                className="border-warning/30 bg-warning/10 text-warning"
              />
            )}
            {expiredCount > 0 && (
              <StatusPill
                label={`${expiredCount} gói hết hạn`}
                className="border-danger/30 bg-danger/10 text-danger"
              />
            )}
            {pendingCount > 0 && project.status !== 'DRAFT' && (
              <StatusPill
                label={`${pendingCount} gói chờ thanh toán`}
                className="border-warning/30 bg-warning/10 text-warning"
              />
            )}
          </div>
        )}

        {/* Thông tin tóm tắt */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-fg-muted">
          <span className="inline-flex items-center gap-1.5">
            <Package className="size-3.5 shrink-0" aria-hidden />
            <span>
              {project.serviceItems.length > 0
                ? `${project.serviceItems.length} gói dịch vụ`
                : 'Chưa có gói dịch vụ'}
            </span>
          </span>
          {project.lead && (
            <span className="inline-flex items-center gap-1.5">
              <UserCheck className="size-3.5 shrink-0" aria-hidden />
              <span>{project.lead.displayName}</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <Calendar className="size-3.5 shrink-0" aria-hidden />
            <span>
              {project.deadline
                ? `Hạn ${formatDate(project.deadline)}`
                : `Tạo ${formatDate(project.createdAt)}`}
            </span>
          </span>
        </div>

        {/* Thanh tiến độ gọn khi dự án đang triển khai */}
        {showProgress && progress && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-fg-muted">
              <span>Tiến độ triển khai</span>
              <span className="font-semibold text-fg tabular-nums">{progress.progressPct}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-line/70">
              <div
                className="grow-x h-full rounded-full bg-primary"
                style={{ width: `${progress.progressPct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Tổng giá trị & CTA xem chi tiết */}
      <div className="flex items-end justify-between gap-3 border-t border-line/70 pt-3">
        <div className="min-w-0">
          <p className="text-[11px] text-fg-muted">Tổng giá trị</p>
          <p className="text-sm font-semibold text-fg tabular-nums">
            {formatVND(project.pricingSummary.grandTotal)}
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium whitespace-nowrap text-primary">
          <span>Xem chi tiết</span>
          <ArrowRight
            className="size-3.5 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5"
            aria-hidden
          />
        </span>
      </div>
    </Link>
  )
}

export function ServicesPage() {
  const [searchParams] = useSearchParams()
  const urlQuery = searchParams.get('q') ?? ''
  return <ServicesPageContent key={urlQuery} initialQuery={urlQuery} />
}

function ServicesPageContent({ initialQuery }: { initialQuery: string }) {
  const navigate = useNavigate()
  const customer = usePortalAuthStore((s) => s.customer)
  const [projects, setProjects] = useState<PortalProject[]>([])
  const [summary, setSummary] = useState<PortalServicesSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState(initialQuery)
  const [submittedQuery, setSubmittedQuery] = useState(initialQuery.trim())
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [showCreateModal, setShowCreateModal] = useState(false)

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoading(true)
      setError(null)
      try {
        const data = await portalService.fetchServices({
          ...(submittedQuery ? { q: submittedQuery } : {}),
          ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
        })
        if (!active) return
        setProjects(data.projects)
        setSummary(data.summary)
      } catch (err) {
        if (!active) return
        setError(getApiErrorMessage(err, 'Không tải được danh sách dịch vụ'))
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [submittedQuery, statusFilter])

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    setSubmittedQuery(query.trim())
  }

  const supportStaff = customer?.supportStaff ?? []

  return (
    <div className="space-y-6">
      <CustomerGreetingCard
        footer={
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div className="min-w-0">
              <h1 className="text-lg font-semibold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.35)] sm:text-xl">
                Dự án &amp; Gói dịch vụ của bạn
              </h1>
              <p className="mt-1 text-xs text-white/80 sm:text-sm">
                Theo dõi trạng thái, thời hạn và chi phí các gói dịch vụ đang sử dụng tại IT VungTau
                Agency.
              </p>
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(true)}
                  className="btn btn-primary text-xs"
                >
                  <Plus className="size-4 shrink-0" aria-hidden />
                  <span>Yêu cầu dự án mới</span>
                </button>
              </div>
            </div>

            {supportStaff.length > 0 && (
              <div className="flex flex-wrap gap-3">
                {supportStaff.map((staff) => (
                  <div
                    key={staff._id}
                    className="flex items-start gap-2.5 rounded-xl border border-white/20 bg-white/12 px-3.5 py-2.5 text-xs text-white backdrop-blur-sm"
                  >
                    {(staff.supportRole ?? staff.role) === 'pm' ? (
                      <UserCheck className="mt-0.5 size-4 shrink-0 text-amber-300" aria-hidden />
                    ) : (
                      <Headphones className="mt-0.5 size-4 shrink-0 text-amber-300" aria-hidden />
                    )}
                    <div className="space-y-0.5">
                      <div className="font-semibold text-white">
                        {(staff.supportRole ?? staff.role) === 'pm'
                          ? 'Kỹ thuật phụ trách'
                          : 'Kinh doanh'}
                        : {staff.displayName}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 text-white/80">
                        {staff.phone && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="size-3" aria-hidden />
                            {staff.phone}
                          </span>
                        )}
                        {staff.email && (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="size-3" aria-hidden />
                            {staff.email}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        }
      />

      {summary && (
        <Reveal delay={50}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="surface p-4">
            <div className="text-xs text-fg-muted">Dự án</div>
            <div className="mt-1 text-2xl font-semibold text-fg tabular-nums">
              {summary.totalProjects}
            </div>
          </div>
          <div className="surface p-4">
            <div className="text-xs text-fg-muted">Gói đang hoạt động</div>
            <div className="mt-1 text-2xl font-semibold text-success-text tabular-nums">
              {summary.activeServices}
            </div>
            {(summary.pendingPaymentServices ?? 0) > 0 && (
              <div className="mt-0.5 text-[11px] font-medium text-warning-text tabular-nums">
                {summary.pendingPaymentServices} gói chờ thanh toán
              </div>
            )}
          </div>
          <div className="surface p-4">
            <div className="text-xs text-fg-muted">Sắp hết hạn</div>
            <div className="mt-1 text-2xl font-semibold text-warning-text tabular-nums">
              {summary.expiringSoonServices}
            </div>
          </div>
          <div className="surface p-4">
            <div className="text-xs text-fg-muted">Hết hạn / Đã hủy</div>
            <div className="mt-1 text-2xl font-semibold text-fg-soft tabular-nums">
              {summary.expiredServices + summary.cancelledServices}
            </div>
          </div>
            </div>
        </Reveal>
      )}

      <Reveal delay={90}>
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
              placeholder="Tìm theo tên dự án hoặc tên gói dịch vụ..."
              aria-label="Tìm theo tên dự án hoặc tên gói dịch vụ"
              className="field pl-9"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Lọc theo trạng thái dự án"
            className="field sm:w-48"
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="ACTIVE">Đang hoạt động</option>
            <option value="DRAFT">Chờ thanh toán</option>
            <option value="PAUSED">Tạm dừng</option>
            <option value="COMPLETED">Hoàn thành</option>
            <option value="CANCELLED">Đã hủy</option>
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
        <div
          className="grid gap-4 md:grid-cols-2"
          role="status"
          aria-label="Đang tải danh sách dự án"
        >
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="surface space-y-4 p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="shimmer h-5 w-44 rounded" />
                <div className="shimmer h-5 w-24 rounded-full" />
              </div>
              <div className="flex flex-wrap gap-3">
                <div className="shimmer h-3.5 w-24 rounded" />
                <div className="shimmer h-3.5 w-28 rounded" />
                <div className="shimmer h-3.5 w-20 rounded" />
              </div>
              <div className="flex items-end justify-between border-t border-line/70 pt-3">
                <div className="space-y-1.5">
                  <div className="shimmer h-3 w-16 rounded" />
                  <div className="shimmer h-4 w-28 rounded" />
                </div>
                <div className="shimmer h-4 w-20 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : projects.length === 0 ? (
        <div className="surface flex flex-col items-center justify-center gap-2 p-10 text-center">
          <Layers className="size-8 text-fg-muted" aria-hidden />
          <h2 className="text-base font-semibold text-fg">
            Chưa có dự án hoặc gói dịch vụ phù hợp
          </h2>
          <p className="text-sm text-fg-muted">
            Khi dự án được tạo cho tài khoản của bạn, thông tin dịch vụ sẽ hiển thị tại đây.
          </p>
        </div>
      ) : (
        <Reveal delay={120}>
          <div className="grid gap-4 md:grid-cols-2">
            {projects.map((project, index) => (
              <ProjectSummaryCard key={project._id} project={project} index={index} />
            ))}
          </div>
        </Reveal>
      )}

      {showCreateModal && (
        <ServiceTicketRequestModal
          initialType="PROJECT_CREATE"
          projects={submittedQuery || statusFilter !== 'all' ? undefined : projects}
          onClose={() => setShowCreateModal(false)}
          onCreated={(created) => {
            setShowCreateModal(false)
            navigate(`/tickets/${created._id}`)
          }}
        />
      )}
    </div>
  )
}

export default ServicesPage
