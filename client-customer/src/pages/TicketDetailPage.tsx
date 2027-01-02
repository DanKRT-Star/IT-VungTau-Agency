import { AlertTriangle, ArrowRight, ExternalLink, Pencil, Send, Star, XCircle } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { InvoicePaymentTicketModal } from '../components/Invoice/InvoicePaymentTicketModal'
import { Reveal } from '../components/Reveal'
import { ReviewModal } from '../components/ReviewModal'
import { ProfileChangeModal } from '../components/Ticket/ProfileChangeModal'
import { TicketStatusBadge, TicketTypeBadge } from '../components/Ticket/TicketStatusBadge'
import {
  INVOICE_PAYMENT_METHOD_LABELS,
  PROFILE_FIELD_LABELS,
  formatProfileFieldValue,
} from '../utils/ticket'
import { portalTicketService } from '../services/portalTicketService'
import { usePortalAuthStore } from '../stores/usePortalAuthStore'
import type {
  InvoicePaymentPayload,
  PortalTicket,
  ProfileChangePayload,
  ServiceTicketPayload,
  TicketStatus,
} from '../types/ticket'
import { getApiErrorMessage } from '../utils/apiError'
import { formatDate, formatDateTime, formatVND, unitLabel } from '../utils/format'
import { isSafeHttpUrl } from '../utils/url'

const TERMINAL_STATUSES: TicketStatus[] = ['DONE', 'REJECTED', 'CANCELLED']

export function TicketDetailPage() {
  const { id: ticketId } = useParams<{ id: string }>()
  return <TicketDetailContent key={ticketId ?? ''} ticketId={ticketId} />
}

function TicketDetailContent({ ticketId }: { ticketId: string | undefined }) {
  const navigate = useNavigate()
  const customer = usePortalAuthStore((s) => s.customer)
  const refreshProfile = usePortalAuthStore((s) => s.refreshProfile)

  const [ticket, setTicket] = useState<PortalTicket | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [messageBody, setMessageBody] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [showEditProfile, setShowEditProfile] = useState(false)
  const [showEditPayment, setShowEditPayment] = useState(false)
  const [showReview, setShowReview] = useState(false)

  const loadTicket = useCallback(async () => {
    if (!ticketId) return
    setLoading(true)
    setError(null)
    try {
      const data = await portalTicketService.getTicketById(ticketId)
      setTicket(data)
      if (data.type === 'PROFILE_CHANGE' && data.status === 'DONE') {
        void refreshProfile()
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Không tải được chi tiết yêu cầu'))
    } finally {
      setLoading(false)
    }
  }, [ticketId, refreshProfile])

  useEffect(() => {
    if (!ticketId) return
    let active = true
    const run = async () => {
      setLoading(true)
      setError(null)
      try {
        const data = await portalTicketService.getTicketById(ticketId)
        if (!active) return
        setTicket(data)
        if (data.type === 'PROFILE_CHANGE' && data.status === 'DONE') {
          void refreshProfile()
        }
      } catch (err) {
        if (!active) return
        setError(getApiErrorMessage(err, 'Không tải được chi tiết yêu cầu'))
      } finally {
        if (active) setLoading(false)
      }
    }
    void run()
    return () => {
      active = false
    }
  }, [ticketId, refreshProfile])

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!ticket || !messageBody.trim()) return
    setSubmitting(true)
    try {
      await portalTicketService.addMessage(ticket._id, messageBody.trim())
      setMessageBody('')
      toast.success('Đã gửi phản hồi')
      await loadTicket()
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Không thể gửi phản hồi'))
    } finally {
      setSubmitting(false)
    }
  }

  const handleCancel = async () => {
    if (!ticket) return
    if (!window.confirm('Bạn có chắc muốn rút lại yêu cầu này?')) return
    setSubmitting(true)
    try {
      const updated = await portalTicketService.cancelTicket(ticket._id)
      setTicket(updated)
      toast.success('Đã rút yêu cầu')
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Không thể rút yêu cầu'))
    } finally {
      setSubmitting(false)
    }
  }

  if (loading && !ticket) {
    return (
      <div className="space-y-4" role="status" aria-label="Đang tải chi tiết yêu cầu">
        <div className="shimmer h-4 w-40 rounded" />
        <div className="surface space-y-4 p-6">
          <div className="flex flex-wrap justify-between gap-3 border-b border-line pb-4">
            <div className="space-y-2">
              <div className="flex gap-2">
                <div className="shimmer h-4 w-24 rounded" />
                <div className="shimmer h-4 w-20 rounded-full" />
              </div>
              <div className="shimmer h-6 w-64 rounded" />
            </div>
            <div className="shimmer h-12 w-40 rounded-lg" />
          </div>
          <div className="shimmer h-20 rounded-xl" />
        </div>
        <div className="surface space-y-3 p-6">
          <div className="shimmer h-5 w-28 rounded" />
          <div className="shimmer h-16 rounded-xl" />
          <div className="shimmer h-16 rounded-xl" />
        </div>
      </div>
    )
  }

  if (!ticket) {
    return (
      <div className="surface p-8 text-center">
        <p className="text-sm text-fg-soft">{error || 'Không tìm thấy yêu cầu.'}</p>
        <button
          type="button"
          onClick={() => navigate('/tickets')}
          className="mt-3 text-xs font-semibold text-primary hover:underline"
        >
          ← Quay lại danh sách yêu cầu
        </button>
      </div>
    )
  }

  const isTerminal = TERMINAL_STATUSES.includes(ticket.status)
  const canWithdraw = !isTerminal && ticket.status !== 'APPROVED'
  const canEditProfileRequest =
    ticket.type === 'PROFILE_CHANGE' &&
    Boolean(customer) &&
    (ticket.status === 'OPEN' || ticket.status === 'NEEDS_INFO')
  const canEditPaymentRequest =
    ticket.type === 'INVOICE_PAYMENT' &&
    (ticket.status === 'OPEN' || ticket.status === 'NEEDS_INFO')

  const profilePayload =
    ticket.type === 'PROFILE_CHANGE'
      ? (ticket.payload as ProfileChangePayload | null)
      : null
  const paymentPayload =
    ticket.type === 'INVOICE_PAYMENT'
      ? (ticket.payload as InvoicePaymentPayload | null)
      : null
  const isServicePayloadType = [
    'PROJECT_CREATE',
    'PROJECT_CANCEL',
    'SERVICE_ADD',
    'SERVICE_RENEW',
    'SERVICE_CANCEL',
  ].includes(ticket.type)
  const servicePayload = isServicePayloadType
    ? (ticket.payload as ServiceTicketPayload | null)
    : null
  const changedEntries = Object.entries(profilePayload?.changes ?? {})
  const messages = ticket.messages ?? []

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('/tickets')}
          className="text-xs font-medium text-fg-muted hover:text-fg"
        >
          ← Quay lại danh sách yêu cầu
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {canEditProfileRequest && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => setShowEditProfile(true)}
              className="btn btn-ghost"
            >
              <Pencil className="size-4 shrink-0" aria-hidden />
              <span>Chỉnh sửa thông tin đề xuất</span>
            </button>
          )}
          {canEditPaymentRequest && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => setShowEditPayment(true)}
              className="btn btn-ghost"
            >
              <Pencil className="size-4 shrink-0" aria-hidden />
              <span>Cập nhật thông tin thanh toán</span>
            </button>
          )}
          {canWithdraw && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleCancel()}
              className="btn btn-danger"
            >
              <XCircle className="size-4 shrink-0" aria-hidden />
              <span>Rút yêu cầu</span>
            </button>
          )}
        </div>
      </div>

      {ticket.status === 'NEEDS_INFO' && (
        <div role="status" className="alert-warning flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div className="text-xs">
            <p className="font-semibold">Đội ngũ đang chờ bạn bổ sung thông tin</p>
            {ticket.reviewNote && <p className="mt-0.5">{ticket.reviewNote}</p>}
          </div>
        </div>
      )}

      <Reveal>
        <div className="surface space-y-4 p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-fg-muted">{ticket.ticketNumber}</span>
              <TicketTypeBadge type={ticket.type} />
              <TicketStatusBadge status={ticket.status} />
            </div>
            <h1 className="text-xl font-semibold text-fg">{ticket.title}</h1>
          </div>
          <div className="text-xs text-fg-muted sm:text-right">
            <div>Ngày gửi: {formatDate(ticket.createdAt)}</div>
            <div>Người tạo: {ticket.createdBy.displayName}</div>
            {ticket.project && <div>Dự án: {ticket.project.projectName}</div>}
          </div>
        </div>

        {ticket.description && (
          <div className="rounded-xl border border-line bg-subtle/40 p-4 text-sm whitespace-pre-wrap text-fg-soft">
            {ticket.description}
          </div>
        )}

        {ticket.reviewNote && ticket.status !== 'NEEDS_INFO' && (
          <div className="rounded-xl border border-line bg-subtle/60 px-4 py-3 text-xs text-fg-soft">
            <strong className="text-fg">Ghi chú xử lý: </strong>
            {ticket.reviewNote}
          </div>
        )}

        {ticket.closedReason && (
          <div className="rounded-xl border border-danger/25 bg-danger/5 px-4 py-3 text-xs text-danger">
            <strong>Lý do: </strong>
            {ticket.closedReason}
          </div>
        )}

        {ticket.status === 'DONE' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-subtle/50 px-4 py-3">
            {ticket.review ? (
              <div className="space-y-0.5 text-xs">
                <p className="inline-flex items-center gap-1.5 font-semibold text-warning">
                  <Star className="size-3.5 fill-warning" aria-hidden />
                  Bạn đã đánh giá {ticket.review.resultRating}/5 sao
                  {ticket.review.staffRating !== null &&
                    ticket.review.primaryStaffName &&
                    ` · ${ticket.review.primaryStaffName}: ${ticket.review.staffRating}/5`}
                </p>
                {ticket.review.comment && (
                  <p className="text-fg-soft">{ticket.review.comment}</p>
                )}
              </div>
            ) : (
              <>
                <p className="text-xs text-fg-soft">
                  Yêu cầu đã hoàn tất! Hãy chia sẻ đánh giá để giúp đội ngũ phục vụ bạn tốt hơn.
                </p>
                <button
                  type="button"
                  onClick={() => setShowReview(true)}
                  className="btn btn-primary py-1.5 text-xs"
                >
                  <Star className="size-3.5 shrink-0" aria-hidden />
                  <span>Đánh giá yêu cầu</span>
                </button>
              </>
            )}
          </div>
        )}
        </div>
      </Reveal>

      {isServicePayloadType &&
        (ticket.type === 'SERVICE_RENEW' || ticket.type === 'SERVICE_ADD') &&
        servicePayload?.invoiceNumber &&
        (ticket.status === 'APPROVED' ||
          ticket.status === 'DONE' ||
          ticket.status === 'CANCELLED' ||
          ticket.status === 'REJECTED') && (
          <div
            role="status"
            className={`surface flex flex-wrap items-center justify-between gap-3 p-4 ${
              ticket.status === 'DONE'
                ? 'border-success/30 bg-success/8'
                : ticket.status === 'APPROVED'
                  ? 'border-primary/30 bg-primary/8'
                  : 'border-line bg-subtle/50'
            }`}
          >
            <div className="space-y-0.5 text-xs">
              <p className="text-sm font-semibold text-fg">
                {ticket.status === 'DONE'
                  ? `Đã thanh toán & tự động ${ticket.type === 'SERVICE_RENEW' ? 'gia hạn' : 'thêm gói dịch vụ'}`
                  : ticket.status === 'APPROVED'
                    ? `Đã xuất hóa đơn ${servicePayload.invoiceNumber} — chờ thanh toán`
                    : ticket.status === 'CANCELLED'
                      ? `Hóa đơn ${servicePayload.invoiceNumber} đã bị hủy`
                      : `Yêu cầu liên quan hóa đơn ${servicePayload.invoiceNumber} đã bị từ chối`}
              </p>
              <p className="text-fg-soft">
                {ticket.status === 'DONE'
                  ? `Hóa đơn: ${servicePayload.invoiceNumber}. Dịch vụ đã được cập nhật tự động.`
                  : ticket.status === 'APPROVED'
                    ? `Sau khi thanh toán (QR động tự động hoặc QR tĩnh chờ duyệt), hệ thống sẽ tự động ${
                        ticket.type === 'SERVICE_RENEW' ? 'gia hạn gói' : 'thêm gói vào dự án'
                      }.`
                    : ticket.status === 'CANCELLED'
                      ? 'Yêu cầu đã bị hủy nên hóa đơn liên kết không còn hiệu lực thanh toán.'
                      : 'Yêu cầu đã bị từ chối.'}
              </p>
            </div>
            {(ticket.status === 'APPROVED' || ticket.status === 'DONE') && (
              <Link
                to={`/invoices?q=${encodeURIComponent(servicePayload.invoiceNumber)}`}
                className="btn btn-primary shrink-0 gap-1.5"
              >
                <span>{ticket.status === 'DONE' ? 'Xem hóa đơn' : 'Đi tới thanh toán'}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden />
              </Link>
            )}
          </div>
        )}

      {isServicePayloadType && servicePayload && (
        <Reveal delay={60}>
          <div className="surface space-y-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-fg">
              Chi tiết yêu cầu dịch vụ / dự án
            </h2>
            {ticket.type === 'SERVICE_CANCEL' && servicePayload.action && (
              <span className="rounded-full border border-warning/30 bg-warning/10 px-2.5 py-0.5 text-xs font-medium text-warning">
                {servicePayload.action === 'UNDO_CANCEL'
                  ? 'Rút yêu cầu hủy gói'
                  : 'Yêu cầu hủy gói'}
              </span>
            )}
          </div>

          {ticket.type === 'PROJECT_CREATE' && (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-line bg-subtle/40 p-4 text-sm sm:grid-cols-3">
              <div>
                <span className="text-xs text-fg-muted">Tình trạng tên miền</span>
                <div className="mt-0.5 font-medium text-fg">
                  {typeof servicePayload.hasExistingDomain === 'boolean'
                    ? servicePayload.hasExistingDomain
                      ? 'Đã có sẵn tên miền'
                      : 'Đăng ký tên miền mới'
                    : '-'}
                </div>
                {servicePayload.hasExistingDomain === false && servicePayload.domainBaseName && (
                  <div className="mt-0.5 text-xs text-fg-muted">
                    Tên website gốc: {servicePayload.domainBaseName}
                  </div>
                )}
              </div>
              <div>
                <span className="text-xs text-fg-muted">Tên dự án / tên miền đề xuất</span>
                <div className="mt-0.5 font-medium text-fg">
                  {servicePayload.projectName || '-'}
                </div>
              </div>
              <div>
                <span className="text-xs text-fg-muted">Ngân sách làm web dự kiến</span>
                <div className="mt-0.5 font-medium text-fg tabular-nums">
                  {formatVND(Number(servicePayload.websiteDevFee || 0))}
                </div>
              </div>
            </div>
          )}

          {ticket.type === 'PROJECT_CANCEL' && (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-line bg-subtle/40 p-4 text-sm sm:grid-cols-2">
              <div>
                <span className="text-xs text-fg-muted">Dự án yêu cầu hủy</span>
                <div className="mt-0.5 font-medium text-fg">
                  {servicePayload.projectName || ticket.project?.projectName || '-'}
                </div>
              </div>
              <div>
                <span className="text-xs text-fg-muted">Số gói dịch vụ đã ghi nhận</span>
                <div className="mt-0.5 font-medium text-fg tabular-nums">
                  {typeof servicePayload.itemCount === 'number' ? servicePayload.itemCount : '-'}
                </div>
              </div>
              {servicePayload.reason && (
                <div className="sm:col-span-2">
                  <span className="text-xs text-fg-muted">Lý do khách gửi</span>
                  <div className="mt-0.5 text-fg-soft">{servicePayload.reason}</div>
                </div>
              )}
            </div>
          )}

          {Array.isArray(servicePayload.items) && servicePayload.items.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-120 text-left text-sm">
                <thead className="border-b border-line bg-subtle text-xs text-fg-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">Gói dịch vụ</th>
                    {ticket.type !== 'SERVICE_CANCEL' && (
                      <>
                        <th className="px-3 py-2 font-medium">Thời lượng</th>
                        <th className="px-3 py-2 text-right font-medium">Đơn giá tạm tính</th>
                        <th className="px-3 py-2 text-right font-medium">Thành tiền (gồm VAT)</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {servicePayload.items.map((item, idx) => (
                    <tr key={item.itemId || item.packageId || idx}>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-fg">{item.packageName}</div>
                        {item.serviceName && (
                          <div className="text-xs text-fg-muted">{item.serviceName}</div>
                        )}
                      </td>
                      {ticket.type !== 'SERVICE_CANCEL' && (
                        <>
                          <td className="px-3 py-2.5 text-fg-soft">
                            {item.duration} {item.durationUnit ? unitLabel(item.durationUnit) : ''}
                          </td>
                          <td className="px-3 py-2.5 text-right text-fg-soft tabular-nums">
                            {formatVND(Number(item.estimatedSellingPrice || 0))}
                            {typeof item.estimatedVatRate === 'number'
                              ? ` (VAT ${item.estimatedVatRate}%)`
                              : ''}
                          </td>
                          <td className="px-3 py-2.5 text-right font-medium text-fg tabular-nums">
                            {formatVND(Number(item.estimatedTotal || 0))}
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {ticket.type !== 'SERVICE_CANCEL' &&
            ticket.type !== 'PROJECT_CANCEL' &&
            typeof servicePayload.estimatedTotal === 'number' && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-subtle/40 px-4 py-3 text-sm">
                <span className="text-fg-soft">Tổng tạm tính</span>
                <strong className="text-base text-success tabular-nums">
                  {formatVND(servicePayload.estimatedTotal)}
                </strong>
              </div>
            )}

          {servicePayload.priceDisclaimer && (
            <p className="text-xs text-fg-muted">{servicePayload.priceDisclaimer}</p>
          )}
          </div>
        </Reveal>
      )}

      {ticket.type === 'INVOICE_PAYMENT' && paymentPayload && (
        <Reveal delay={60}>
          <div className="surface space-y-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-fg">Thông tin thanh toán hóa đơn</h2>
            <span className="rounded-md border border-primary/25 bg-primary/8 px-2.5 py-0.5 font-mono text-xs font-semibold text-primary">
              {paymentPayload.invoiceNumber}
            </span>
          </div>

          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <dt className="text-xs text-fg-muted">Số tiền cần thanh toán</dt>
              <dd className="mt-0.5 font-semibold text-fg tabular-nums">
                {formatVND(Number(paymentPayload.expectedAmount ?? 0))}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-fg-muted">Số tiền khách báo đã chuyển</dt>
              <dd className="mt-0.5 font-semibold text-primary tabular-nums">
                {formatVND(Number(paymentPayload.amount ?? 0))}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-fg-muted">Hình thức</dt>
              <dd className="mt-0.5 font-medium text-fg">
                {INVOICE_PAYMENT_METHOD_LABELS[paymentPayload.paymentMethod] ||
                  paymentPayload.paymentMethod}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-fg-muted">Thời gian thanh toán</dt>
              <dd className="mt-0.5 text-fg-soft">
                {formatDateTime(paymentPayload.paidAt)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-fg-muted">Ngân hàng / ví</dt>
              <dd className="mt-0.5 text-fg-soft">{paymentPayload.bankName || '-'}</dd>
            </div>
            <div>
              <dt className="text-xs text-fg-muted">Người chuyển / chủ TK</dt>
              <dd className="mt-0.5 text-fg-soft">
                {paymentPayload.senderName || '-'}
                {paymentPayload.senderAccountLast4
                  ? ` (${paymentPayload.senderAccountLast4})`
                  : ''}
              </dd>
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <dt className="text-xs text-fg-muted">Mã giao dịch / tham chiếu</dt>
              <dd className="mt-0.5 font-mono text-fg">{paymentPayload.transactionRef || '-'}</dd>
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <dt className="text-xs text-fg-muted">Nội dung chuyển khoản</dt>
              <dd className="mt-0.5 text-fg-soft">{paymentPayload.transferNote || '-'}</dd>
            </div>
            {paymentPayload.proofUrl && (
              <div className="sm:col-span-2 lg:col-span-3">
                <dt className="text-xs text-fg-muted">Link biên lai</dt>
                <dd className="mt-0.5">
                  {isSafeHttpUrl(paymentPayload.proofUrl) ? (
                    <a
                      href={paymentPayload.proofUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 break-all text-xs font-medium text-primary hover:underline"
                    >
                      <span>{paymentPayload.proofUrl}</span>
                      <ExternalLink className="size-3.5 shrink-0" aria-hidden />
                    </a>
                  ) : (
                    <span className="break-all text-xs text-fg-soft">
                      {paymentPayload.proofUrl}
                    </span>
                  )}
                </dd>
              </div>
            )}
          </dl>
          </div>
        </Reveal>
      )}

      {ticket.type === 'PROFILE_CHANGE' && changedEntries.length > 0 && (
        <Reveal delay={60}>
          <div className="surface space-y-3 p-6">
          <h2 className="text-base font-semibold text-fg">Thông tin đề xuất thay đổi</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-120 text-left text-sm">
              <thead className="border-b border-line bg-subtle text-xs text-fg-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Trường thông tin</th>
                  <th className="px-3 py-2 font-medium">Giá trị trước</th>
                  <th className="px-3 py-2 font-medium">Giá trị mới</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {changedEntries.map(([field, nextVal]) => (
                  <tr key={field}>
                    <td className="px-3 py-2.5 font-medium text-fg">
                      {PROFILE_FIELD_LABELS[field] || field}
                    </td>
                    <td className="px-3 py-2.5 text-fg-muted">
                      {formatProfileFieldValue(field, profilePayload?.previousSnapshot?.[field])}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-success">
                      {formatProfileFieldValue(field, nextVal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </div>
        </Reveal>
      )}

      <Reveal delay={100}>
        <div className="surface space-y-4 p-6">
          <h2 className="text-base font-semibold text-fg">Trao đổi</h2>

        {messages.length === 0 ? (
          <p className="text-sm text-fg-muted">Chưa có tin nhắn nào.</p>
        ) : (
          <div className="space-y-3">
            {messages.map((msg) => (
              <div
                key={msg._id}
                className={`rounded-xl border p-3.5 text-sm ${
                  msg.authorType === 'system'
                    ? 'border-line bg-subtle/50 text-xs text-fg-muted'
                    : msg.authorType === 'customer'
                      ? 'border-primary/25 bg-primary/5'
                      : 'border-line bg-subtle/40'
                }`}
              >
                {msg.authorType !== 'system' && (
                  <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                    <strong className="text-fg">{msg.authorName}</strong>
                    <span className="text-fg-muted">{formatDate(msg.createdAt)}</span>
                  </div>
                )}
                <p className="whitespace-pre-wrap text-fg-soft">{msg.body}</p>
              </div>
            ))}
          </div>
        )}

        {!isTerminal && (
          <form
            onSubmit={(e) => void handleSendMessage(e)}
            className="space-y-3 border-t border-line pt-4"
          >
            <textarea
              rows={3}
              maxLength={4000}
              aria-label="Nội dung phản hồi"
              value={messageBody}
              onChange={(e) => setMessageBody(e.target.value)}
              placeholder="Nhập phản hồi hoặc thông tin bổ sung..."
              className="field"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting || !messageBody.trim()}
                className="btn btn-primary"
              >
                <Send className="size-4 shrink-0" aria-hidden />
                <span>{submitting ? 'Đang gửi...' : 'Gửi phản hồi'}</span>
              </button>
            </div>
          </form>
        )}
        </div>
      </Reveal>

      {showEditProfile && customer && (
        <ProfileChangeModal
          customer={customer}
          editingTicket={ticket}
          initialChanges={profilePayload?.changes}
          onClose={() => setShowEditProfile(false)}
          onSaved={(updated) => {
            setShowEditProfile(false)
            setTicket(updated)
          }}
        />
      )}
      {showEditPayment && paymentPayload && (
        <InvoicePaymentTicketModal
          editingTicket={ticket}
          initialPayload={paymentPayload}
          onClose={() => setShowEditPayment(false)}
          onSaved={(updated) => {
            setShowEditPayment(false)
            setTicket(updated)
          }}
        />
      )}
      {showReview && (
        <ReviewModal
          targetType="TICKET"
          targetId={ticket._id}
          targetName={`${ticket.ticketNumber} - ${ticket.title}`}
          primaryStaffName={ticket.completedBy?.displayName || ticket.reviewedBy?.displayName}
          onClose={() => setShowReview(false)}
          onSubmitted={(review) => {
            setShowReview(false)
            setTicket((prev) => (prev ? { ...prev, review } : prev))
          }}
        />
      )}
    </div>
  )
}

export default TicketDetailPage
