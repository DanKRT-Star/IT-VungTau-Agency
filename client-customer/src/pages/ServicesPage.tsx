import {
  ChevronDown,
  ChevronUp,
  Headphones,
  Layers,
  Mail,
  Phone,
  Plus,
  Search,
  UserCheck,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  ServiceTicketRequestModal,
  type ServiceTicketRequestType,
} from '../components/Ticket/ServiceTicketRequestModal'
import { portalService } from '../services/portalService'
import { usePortalAuthStore } from '../stores/usePortalAuthStore'
import type {
  PortalProject,
  PortalServiceItem,
  PortalServicesSummary,
  ProjectStatus,
  ServiceItemStatus,
} from '../types/portal'
import { getApiErrorMessage } from '../utils/apiError'
import { formatDate, formatVND, getRemainingDaysMeta, unitLabel } from '../utils/format'
import { getActiveItemsBlockingProjectCancel } from '../utils/ticket'

const PROJECT_STATUS_META: Record<ProjectStatus, { label: string; className: string }> = {
  DRAFT: { label: 'Chờ thanh toán', className: 'border-warning/30 bg-warning/10 text-warning' },
  ACTIVE: { label: 'Đang hoạt động', className: 'border-success/30 bg-success/10 text-success' },
  PAUSED: { label: 'Tạm dừng', className: 'border-warning/30 bg-warning/10 text-warning' },
  COMPLETED: { label: 'Hoàn thành', className: 'border-primary/30 bg-primary/10 text-primary' },
  CANCELLED: { label: 'Đã hủy', className: 'border-danger/30 bg-danger/10 text-danger' },
}

const ITEM_STATUS_META: Record<ServiceItemStatus, { label: string; className: string }> = {
  PENDING_PAYMENT: { label: 'Chờ thanh toán', className: 'border-warning/30 bg-warning/10 text-warning' },
  ACTIVE: { label: 'Đang hoạt động', className: 'border-success/30 bg-success/10 text-success' },
  EXPIRING_SOON: { label: 'Sắp hết hạn', className: 'border-warning/30 bg-warning/10 text-warning' },
  EXPIRED: { label: 'Đã hết hạn', className: 'border-danger/30 bg-danger/10 text-danger' },
  RENEWED: { label: 'Đã gia hạn', className: 'border-primary/30 bg-primary/10 text-primary' },
  CANCELLED: { label: 'Đã hủy', className: 'border-line bg-subtle text-fg-muted' },
}

function StatusPill({ label, className }: { label: string; className: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${className}`}
    >
      {label}
    </span>
  )
}

function ServiceItemRow({
  item,
  projectStatus,
  nowMs,
  onRequestAction,
}: {
  item: PortalServiceItem
  projectStatus: PortalProject['status']
  nowMs: number
  onRequestAction: (
    type: ServiceTicketRequestType,
    itemId: string,
    cancelAction?: 'CANCEL' | 'UNDO_CANCEL'
  ) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const statusMeta = ITEM_STATUS_META[item.status] ?? ITEM_STATUS_META.ACTIVE
  const isPendingPayment = item.status === 'PENDING_PAYMENT'
  const remaining =
    item.status === 'CANCELLED' || isPendingPayment
      ? null
      : getRemainingDaysMeta(item.endDate, nowMs)
  const hasRenewals = item.renewals.length > 0
  const showCatalogPrice =
    item.renewalPricing.sellingPrice !== item.sellingPrice ||
    item.renewalPricing.vatRate !== item.vatRate

  return (
    <div className="rounded-xl border border-line bg-subtle/40 p-4">
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-fg">{item.packageName}</h3>
            {item.service && (
              <span className="rounded-md border border-line bg-surface px-2 py-0.5 text-xs text-fg-muted">
                {item.service.name}
              </span>
            )}
            <StatusPill label={statusMeta.label} className={statusMeta.className} />
            {item.cancelAtEnd && item.status !== 'CANCELLED' && (
              <StatusPill
                label="Sẽ hủy khi hết kỳ"
                className="border-warning/30 bg-warning/10 text-warning"
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-fg-soft">
            <span>
              Chu kỳ: <strong className="text-fg">{item.duration} {unitLabel(item.durationUnit)}</strong>
            </span>
            <span>
              Hiệu lực:{' '}
              {isPendingPayment ? (
                <strong className="text-warning">Dự kiến kích hoạt sau khi thanh toán</strong>
              ) : (
                <strong className="text-fg">
                  {formatDate(item.startDate)} → {formatDate(item.endDate)}
                </strong>
              )}
            </span>
            {remaining && <span className={remaining.className}>{remaining.label}</span>}
          </div>

          {item.cancelAtEnd && item.cancelReason && (
            <p className="text-xs text-warning">Lý do yêu cầu hủy: {item.cancelReason}</p>
          )}
          {item.status !== 'CANCELLED' &&
            !isPendingPayment &&
            projectStatus !== 'CANCELLED' &&
            projectStatus !== 'DRAFT' && (
              <div className="flex flex-wrap gap-2 pt-1.5">
                <button
                  type="button"
                  onClick={() => onRequestAction('SERVICE_RENEW', item._id)}
                  className="btn btn-ghost px-2.5 py-1 text-xs"
                >
                  Yêu cầu gia hạn
                </button>
                {item.cancelAtEnd && ['ACTIVE', 'EXPIRING_SOON'].includes(item.status) ? (
                  <button
                    type="button"
                    onClick={() => onRequestAction('SERVICE_CANCEL', item._id, 'UNDO_CANCEL')}
                    className="btn btn-ghost px-2.5 py-1 text-xs"
                  >
                    Rút yêu cầu hủy
                  </button>
                ) : !item.cancelAtEnd ? (
                  <button
                    type="button"
                    onClick={() => onRequestAction('SERVICE_CANCEL', item._id, 'CANCEL')}
                    className="btn btn-ghost px-2.5 py-1 text-xs text-danger"
                  >
                    Yêu cầu hủy
                  </button>
                ) : null}
              </div>
            )}
        </div>

        <div className="shrink-0 text-left md:text-right">
          <div className="text-sm font-semibold text-fg tabular-nums">
            {formatVND(item.sellingPrice)}
            <span className="text-xs font-normal text-fg-muted">/{unitLabel(item.durationUnit)}</span>
          </div>
          <div className="text-xs text-fg-muted tabular-nums">VAT {item.vatRate}%</div>
          {showCatalogPrice && (
            <div className="mt-0.5 text-xs text-fg-soft tabular-nums">
              Giá gia hạn hiện tại: {formatVND(item.renewalPricing.sellingPrice)} (VAT{' '}
              {item.renewalPricing.vatRate}%)
            </div>
          )}
        </div>
      </div>

      {hasRenewals && (
        <div className="mt-3 border-t border-line pt-2.5">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
            <span>Lịch sử gia hạn ({item.renewals.length} lần)</span>
          </button>

          {expanded && (
            <div className="mt-2 space-y-1.5">
              {item.renewals.map((ren) => (
                <div
                  key={ren._id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-fg-soft"
                >
                  <span>
                    Gia hạn <strong className="text-fg">{ren.duration} {unitLabel(ren.durationUnit)}</strong> · Ngày{' '}
                    {formatDate(ren.renewedAt)}
                    {ren.newEndDate ? ` (hạn mới ${formatDate(ren.newEndDate)})` : ''}
                  </span>
                  <span className="font-medium text-fg tabular-nums">
                    {formatVND(ren.sellingPrice)}/{unitLabel(ren.durationUnit)} (VAT {ren.vatRate}%)
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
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
  const [ticketModal, setTicketModal] = useState<{
    type: ServiceTicketRequestType
    projectId?: string
    itemId?: string
    cancelAction?: 'CANCEL' | 'UNDO_CANCEL'
  } | null>(null)
  const [nowMs] = useState(() => Date.now())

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
      <div className="surface p-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <p className="text-xs font-semibold tracking-wider text-primary uppercase">
              Xin chào, {customer?.fullName}
            </p>
            <h1 className="mt-1 text-xl font-semibold text-fg">Dự án &amp; Gói dịch vụ của bạn</h1>
            <p className="mt-1 text-sm text-fg-muted">
              Theo dõi trạng thái, thời hạn và chi phí các gói dịch vụ đang sử dụng tại IT VungTau Agency.
            </p>
            <div className="mt-3">
              <button
                type="button"
                onClick={() => setTicketModal({ type: 'PROJECT_CREATE' })}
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
                  className="flex items-start gap-2.5 rounded-xl border border-line bg-subtle/60 px-3.5 py-2.5 text-xs"
                >
                  {staff.role === 'pm' ? (
                    <UserCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  ) : (
                    <Headphones className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  )}
                  <div className="space-y-0.5">
                    <div className="font-semibold text-fg">
                      {staff.role === 'pm' ? 'Kĩ thuật phụ trách' : 'Kinh doanh'}: {staff.displayName}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 text-fg-muted">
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
      </div>

      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="surface p-4">
            <div className="text-xs text-fg-muted">Dự án</div>
            <div className="mt-1 text-2xl font-semibold text-fg tabular-nums">
              {summary.totalProjects}
            </div>
          </div>
          <div className="surface p-4">
            <div className="text-xs text-fg-muted">Gói đang hoạt động</div>
            <div className="mt-1 text-2xl font-semibold text-success tabular-nums">
              {summary.activeServices}
            </div>
          </div>
          <div className="surface p-4">
            <div className="text-xs text-fg-muted">Sắp hết hạn</div>
            <div className="mt-1 text-2xl font-semibold text-warning tabular-nums">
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
      )}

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

      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      {loading ? (
        <div className="surface p-8 text-center text-sm text-fg-muted">Đang tải dữ liệu...</div>
      ) : projects.length === 0 ? (
        <div className="surface flex flex-col items-center justify-center gap-2 p-10 text-center">
          <Layers className="size-8 text-fg-muted" aria-hidden />
          <h2 className="text-base font-semibold text-fg">Chưa có dự án hoặc gói dịch vụ phù hợp</h2>
          <p className="text-sm text-fg-muted">
            Khi dự án được tạo cho tài khoản của bạn, thông tin dịch vụ sẽ hiển thị tại đây.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {projects.map((project) => {
            const meta = PROJECT_STATUS_META[project.status] ?? PROJECT_STATUS_META.ACTIVE
            return (
              <section key={project._id} className="surface space-y-4 p-5">
                <div className="flex flex-col justify-between gap-3 border-b border-line pb-4 sm:flex-row sm:items-start">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold text-fg">{project.projectName}</h2>
                      <StatusPill label={meta.label} className={meta.className} />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-fg-muted">
                      {project.lead && (
                        <span>
                          Kĩ thuật phụ trách:{' '}
                          <strong className="text-fg-soft">
                            {project.lead.displayName}
                            {project.lead.phone ? ` (${project.lead.phone})` : ''}
                          </strong>
                        </span>
                      )}
                      {project.deadline && (
                        <span>Hạn bàn giao: {formatDate(project.deadline)}</span>
                      )}
                      <span>Ngày tạo: {formatDate(project.createdAt)}</span>
                    </div>
                  </div>

                  <div className="rounded-xl border border-line bg-subtle/60 px-4 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-6">
                      <span className="text-fg-muted">Phí làm web:</span>
                      <span className="font-medium text-fg tabular-nums">
                        {formatVND(project.websiteDevFee)}
                      </span>
                    </div>
                    {project.discount > 0 && (
                      <div className="mt-1 flex items-center justify-between gap-6">
                        <span className="text-fg-muted">Giảm giá:</span>
                        <span className="font-medium text-success tabular-nums">
                          -{formatVND(project.discount)}
                        </span>
                      </div>
                    )}
                    <div className="mt-1 flex items-center justify-between gap-6 border-t border-line pt-1">
                      <span className="font-medium text-fg-soft">Tổng giá trị:</span>
                      <span className="text-sm font-semibold text-fg tabular-nums">
                        {formatVND(project.pricingSummary.grandTotal)}
                      </span>
                    </div>
                  </div>
                </div>

                {project.status !== 'CANCELLED' &&
                  (() => {
                    const canRequestCancelStatus = ['DRAFT', 'ACTIVE', 'PAUSED'].includes(
                      project.status
                    )
                    const blockingItems =
                      canRequestCancelStatus && project.status !== 'DRAFT'
                        ? getActiveItemsBlockingProjectCancel(project.serviceItems, nowMs)
                        : []
                    const canCancelProject = canRequestCancelStatus && blockingItems.length === 0
                    return (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {canRequestCancelStatus && blockingItems.length > 0 && (
                          <span className="text-xs text-fg-muted">
                            Còn {blockingItems.length} gói chưa hủy / chưa hết hạn
                          </span>
                        )}
                        {canRequestCancelStatus && (
                          <button
                            type="button"
                            disabled={!canCancelProject}
                            onClick={() =>
                              setTicketModal({ type: 'PROJECT_CANCEL', projectId: project._id })
                            }
                            title={
                              canCancelProject
                                ? 'Gửi yêu cầu hủy dự án'
                                : 'Chỉ có thể hủy dự án khi tất cả gói dịch vụ đã được hủy hoặc hết hạn'
                            }
                            className="btn btn-ghost text-xs text-danger disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Yêu cầu hủy dự án
                          </button>
                        )}
                        {project.status !== 'DRAFT' && (
                          <button
                            type="button"
                            onClick={() =>
                              setTicketModal({ type: 'SERVICE_ADD', projectId: project._id })
                            }
                            className="btn btn-ghost text-xs"
                          >
                            <Plus className="size-4 shrink-0" aria-hidden />
                            <span>Thêm gói dịch vụ</span>
                          </button>
                        )}
                      </div>
                    )
                  })()}

                {project.serviceItems.length === 0 ? (
                  <p className="text-sm text-fg-muted">Dự án này chưa có gói dịch vụ đi kèm.</p>
                ) : (
                  <div className="space-y-3">
                    {project.serviceItems.map((item) => (
                      <ServiceItemRow
                        key={item._id}
                        item={item}
                        projectStatus={project.status}
                        nowMs={nowMs}
                        onRequestAction={(type, itemId, cancelAction) =>
                          setTicketModal({
                            type,
                            projectId: project._id,
                            itemId,
                            cancelAction,
                          })
                        }
                      />
                    ))}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      )}

      {ticketModal && (
        <ServiceTicketRequestModal
          initialType={ticketModal.type}
          initialProjectId={ticketModal.projectId}
          initialItemId={ticketModal.itemId}
          initialCancelAction={ticketModal.cancelAction}
          projects={submittedQuery || statusFilter !== 'all' ? undefined : projects}
          onClose={() => setTicketModal(null)}
          onCreated={(created) => {
            setTicketModal(null)
            navigate(`/tickets/${created._id}`)
          }}
        />
      )}
    </div>
  )
}

export default ServicesPage
