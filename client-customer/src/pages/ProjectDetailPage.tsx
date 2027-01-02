import { ArrowLeft, Calendar, Plus, UserCheck } from 'lucide-react'
import { useEffect, useState, type CSSProperties } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ProjectDeliveryPanel } from '../components/ProjectDeliveryPanel'
import { Reveal } from '../components/Reveal'
import { ServiceItemRow } from '../components/Project/ServiceItemRow'
import { PROJECT_STATUS_META } from '../components/Project/projectMeta'
import { StatusPill } from '../components/Project/StatusPill'
import { ReviewModal } from '../components/ReviewModal'
import {
  ServiceTicketRequestModal,
  type ServiceTicketRequestType,
} from '../components/Ticket/ServiceTicketRequestModal'
import { portalService } from '../services/portalService'
import { usePortalAuthStore } from '../stores/usePortalAuthStore'
import type { PortalProject } from '../types/portal'
import { getApiErrorMessage } from '../utils/apiError'
import { formatDate, formatVND } from '../utils/format'
import { getActiveItemsBlockingProjectCancel } from '../utils/ticket'

export function ProjectDetailPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const customer = usePortalAuthStore((s) => s.customer)

  const [project, setProject] = useState<PortalProject | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [ticketModal, setTicketModal] = useState<{
    type: ServiceTicketRequestType
    itemId?: string
    cancelAction?: 'CANCEL' | 'UNDO_CANCEL'
  } | null>(null)
  const [showReview, setShowReview] = useState(false)
  const [nowMs] = useState(() => Date.now())

  useEffect(() => {
    let active = true
    const load = async () => {
      if (!id) {
        setError('Không tìm thấy mã dự án.')
        setLoading(false)
        return
      }
      setLoading(true)
      setError(null)
      try {
        const data = await portalService.fetchProjectById(id)
        if (!active) return
        setProject(data)
      } catch (err) {
        if (!active) return
        setError(getApiErrorMessage(err, 'Không tải được thông tin dự án.'))
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [id])

  const backLink = (
    <Link
      to="/services"
      className="inline-flex items-center gap-1.5 text-xs font-medium text-fg-muted transition-colors hover:text-primary"
    >
      <ArrowLeft className="size-3.5 shrink-0" aria-hidden />
      <span>Quay lại danh sách dự án</span>
    </Link>
  )

  if (loading) {
    return (
      <div className="space-y-4" role="status" aria-label="Đang tải chi tiết dự án">
        {backLink}
        <div className="surface space-y-4 p-5">
          <div className="flex flex-col gap-4 border-b border-line pb-4 sm:flex-row sm:justify-between">
            <div className="space-y-2">
              <div className="shimmer h-6 w-52 rounded" />
              <div className="shimmer h-3.5 w-64 rounded" />
            </div>
            <div className="shimmer h-20 w-full rounded-xl sm:w-60" />
          </div>
          <div className="shimmer h-24 rounded-xl" />
        </div>
        <div className="surface space-y-3 p-5">
          <div className="shimmer h-5 w-44 rounded" />
          <div className="shimmer h-24 rounded-xl" />
          <div className="shimmer h-24 rounded-xl" />
        </div>
      </div>
    )
  }

  if (error || !project) {
    return (
      <div className="space-y-4">
        {backLink}
        <div role="alert" className="alert-error">
          {error || 'Không tìm thấy dự án.'}
        </div>
      </div>
    )
  }

  const meta = PROJECT_STATUS_META[project.status] ?? PROJECT_STATUS_META.ACTIVE
  const canRequestCancelStatus = ['DRAFT', 'ACTIVE', 'PAUSED'].includes(project.status)
  const blockingItems =
    canRequestCancelStatus && project.status !== 'DRAFT'
      ? getActiveItemsBlockingProjectCancel(project.serviceItems, nowMs)
      : []
  const canCancelProject = canRequestCancelStatus && blockingItems.length === 0

  return (
    <div className="space-y-5">
      {backLink}

      {/* Tổng quan & chi phí */}
      <Reveal>
        <section className="surface space-y-4 p-5">
        <div className="flex flex-col justify-between gap-4 border-b border-line pb-4 sm:flex-row sm:items-start">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold text-fg wrap-break-word">
                {project.projectName}
              </h1>
              <StatusPill label={meta.label} className={meta.className} />
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-fg-muted">
              {project.lead && (
                <span className="inline-flex items-center gap-1.5">
                  <UserCheck className="size-3.5 shrink-0 text-primary" aria-hidden />
                  <span>
                    Kĩ thuật phụ trách:{' '}
                    <strong className="text-fg-soft">
                      {project.lead.displayName}
                      {project.lead.phone ? ` (${project.lead.phone})` : ''}
                    </strong>
                  </span>
                </span>
              )}
              {project.deadline && (
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="size-3.5 shrink-0" aria-hidden />
                  <span>Hạn bàn giao: {formatDate(project.deadline)}</span>
                </span>
              )}
              <span>Ngày tạo: {formatDate(project.createdAt)}</span>
            </div>
          </div>

          <div className="shrink-0 rounded-xl border border-line bg-subtle/60 px-4 py-3 text-xs sm:min-w-60">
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
            <div className="mt-1.5 flex items-center justify-between gap-6 border-t border-line pt-1.5">
              <span className="font-medium text-fg-soft">Tổng giá trị:</span>
              <span className="text-sm font-semibold text-fg tabular-nums">
                {formatVND(project.pricingSummary.grandTotal)}
              </span>
            </div>
          </div>
        </div>

        {project.status !== 'CANCELLED' && (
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
                onClick={() => setTicketModal({ type: 'PROJECT_CANCEL' })}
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
                onClick={() => setTicketModal({ type: 'SERVICE_ADD' })}
                className="btn btn-primary text-xs"
              >
                <Plus className="size-4 shrink-0" aria-hidden />
                <span>Thêm gói dịch vụ</span>
              </button>
            )}
          </div>
        )}

        <ProjectDeliveryPanel
          project={project}
          onAccepted={(updated) => {
            setProject(updated)
            setShowReview(true)
          }}
          onRevisionCreated={(ticketId) => navigate(`/tickets/${ticketId}`)}
          onOpenReview={() => setShowReview(true)}
        />
        </section>
      </Reveal>

      {/* Danh sách gói dịch vụ */}
      <Reveal delay={80}>
        <section className="surface space-y-4 p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-fg">
            Gói dịch vụ đi kèm ({project.serviceItems.length})
          </h2>
        </div>

        {project.serviceItems.length === 0 ? (
          <p className="py-4 text-center text-sm text-fg-muted">
            Dự án này chưa có gói dịch vụ đi kèm.
          </p>
        ) : (
          <div className="space-y-3">
            {project.serviceItems.map((item, idx) => (
              <div
                key={item._id}
                className="row-in"
                style={{ '--i': Math.min(idx, 10) } as CSSProperties}
              >
                <ServiceItemRow
                  item={item}
                  projectStatus={project.status}
                  nowMs={nowMs}
                  onRequestAction={(type, itemId, cancelAction) =>
                    setTicketModal({ type, itemId, cancelAction })
                  }
                />
              </div>
            ))}
          </div>
        )}
        </section>
      </Reveal>

      {ticketModal && (
        <ServiceTicketRequestModal
          initialType={ticketModal.type}
          initialProjectId={project._id}
          initialItemId={ticketModal.itemId}
          initialCancelAction={ticketModal.cancelAction}
          projects={[project]}
          onClose={() => setTicketModal(null)}
          onCreated={(created) => {
            setTicketModal(null)
            navigate(`/tickets/${created._id}`)
          }}
        />
      )}

      {showReview && (() => {
        const primaryStaff = project.completedLead ?? project.lead
        const primaryId = primaryStaff?._id
        const supportStaffName = customer?.supportStaff?.find(
          (s) => (s.supportRole ?? s.role) === 'sales' && s._id !== primaryId
        )?.displayName
        return (
          <ReviewModal
            targetType="PROJECT"
            targetId={project._id}
            targetName={project.projectName}
            primaryStaffName={primaryStaff?.displayName}
            supportStaffName={supportStaffName}
            onClose={() => setShowReview(false)}
            onSubmitted={(review) => {
              setProject((prev) => (prev ? { ...prev, review } : prev))
              setShowReview(false)
            }}
          />
        )
      })()}
    </div>
  )
}

export default ProjectDetailPage
