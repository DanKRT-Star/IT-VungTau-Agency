import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  EyeOff,
  HelpCircle,
  PlayCircle,
  Send,
  ShieldAlert,
  XCircle,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Reveal } from '../components/Animation/Reveal'
import { TicketStatusBadge, TicketTypeBadge } from '../components/Ticket/TicketStatusBadge'
import {
  INVOICE_PAYMENT_METHOD_LABELS,
  PROFILE_FIELD_LABELS,
  formatProfileFieldValue,
} from '../utils/ticket'
import { isSafeHttpUrl } from '../utils/url'
import { Badge } from '../components/ui/Badge'
import { FormModal } from '../components/ui/FormModal'
import { usePermissions } from '../hooks/usePermissions'
import { useAuthStore } from '../stores/useAuthStore'
import { useTicketStore } from '../stores/useTicketStore'
import type {
  InvoicePaymentPayload,
  ProfileChangePayload,
  ServiceTicketPayload,
  TicketStatus,
} from '../types/ticket'
import { formatTimestamp, formatVND } from '../utils/format'
import { periodLabel } from '../utils/projectDraft'
import { getRoleLabel } from '../utils/roleLabel'

const TERMINAL_STATUSES: TicketStatus[] = ['DONE', 'REJECTED', 'CANCELLED']

type ActionDialogState = {
  targetStatus: TicketStatus
  title: string
  description: string
  requireReason: boolean
  confirmLabel: string
  toneClass: string
} | null

export function TicketDetailPage() {
  const { id: ticketId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const currentUser = useAuthStore((s) => s.user)
  const {
    canManageTickets,
    canApproveProfileTickets,
    canApproveServiceTickets,
    canViewAllTickets,
    canUpdatePayment,
    canViewAllProjects,
  } = usePermissions()

  const {
    selectedTicket,
    loading,
    submitting,
    error,
    fetchTicketById,
    updateTicketStatus,
    addMessage,
  } = useTicketStore()
  const ticket = selectedTicket?._id === ticketId ? selectedTicket : null

  const [messageBody, setMessageBody] = useState('')
  const [isInternalNote, setIsInternalNote] = useState(false)
  const [dialog, setDialog] = useState<ActionDialogState>(null)
  const [dialogNote, setDialogNote] = useState('')
  const [dialogError, setDialogError] = useState<string | null>(null)

  useEffect(() => {
    if (ticketId) void fetchTicketById(ticketId)
  }, [ticketId, fetchTicketById])

  if (loading && !ticket) {
    return (
      <div className="space-y-4" role="status" aria-label="Đang tải chi tiết ticket">
        <div className="shimmer h-36 rounded-2xl" />
        <div className="shimmer h-64 rounded-2xl" />
      </div>
    )
  }

  if (!ticket) {
    return (
      <div className="surface p-8 text-center">
        <p className="text-sm text-fg-soft">{error || 'Không tìm thấy ticket.'}</p>
        <button
          type="button"
          onClick={() => navigate('/tickets')}
          className="mt-3 text-xs font-semibold text-success hover:underline"
        >
          ← Quay lại danh sách Ticket
        </button>
      </div>
    )
  }

  const isTerminal = TERMINAL_STATUSES.includes(ticket.status)
  const isCreatorSelf =
    ticket.createdByType === 'user' &&
    Boolean(currentUser?._id) &&
    ticket.createdByUser?._id === currentUser?._id

  const hasApprovePermission = (() => {
    if (
      ticket.type === 'PROFILE_CHANGE' ||
      ticket.type === 'PROJECT_CREATE' ||
      ticket.type === 'PROJECT_CANCEL'
    ) {
      return canApproveProfileTickets
    }
    if (ticket.type === 'INVOICE_PAYMENT') {
      return (
        canUpdatePayment &&
        (canViewAllProjects || String(ticket.project?.leadId ?? '') === String(currentUser?._id ?? ''))
      )
    }
    if (['SERVICE_ADD', 'SERVICE_RENEW', 'SERVICE_CANCEL'].includes(ticket.type)) {
      return (
        canApproveServiceTickets &&
        (canViewAllTickets || String(ticket.project?.leadId ?? '') === String(currentUser?._id ?? ''))
      )
    }
    return canManageTickets
  })()

  const canApproveOrReject = !isCreatorSelf && hasApprovePermission

  const openActionDialog = (next: NonNullable<ActionDialogState>) => {
    setDialog(next)
    setDialogNote('')
    setDialogError(null)
  }

  const submitDialog = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!dialog) return
    const trimmed = dialogNote.trim()
    if (dialog.requireReason && !trimmed) {
      setDialogError('Vui lòng nhập lý do / nội dung.')
      return
    }
    const updated = await updateTicketStatus(ticket._id, {
      status: dialog.targetStatus,
      ...(dialog.requireReason ? { reason: trimmed } : {}),
      ...(trimmed ? { reviewNote: trimmed } : {}),
    })
    if (updated) {
      setDialog(null)
    } else {
      setDialogError(useTicketStore.getState().error || 'Không thể cập nhật trạng thái ticket.')
      if (dialog.targetStatus === 'APPROVED') {
        void fetchTicketById(ticket._id)
      }
    }
  }

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!messageBody.trim()) return
    const created = await addMessage(ticket._id, {
      body: messageBody.trim(),
      isInternalNote: isTerminal ? true : isInternalNote,
    })
    if (created) {
      setMessageBody('')
      setIsInternalNote(false)
    }
  }

  const profilePayload =
    ticket.type === 'PROFILE_CHANGE'
      ? (ticket.payload as ProfileChangePayload | null)
      : null
  const paymentPayload =
    ticket.type === 'INVOICE_PAYMENT'
      ? (ticket.payload as InvoicePaymentPayload | null)
      : null
  const paymentAmountMismatch =
    paymentPayload !== null &&
    typeof paymentPayload.expectedAmount === 'number' &&
    Math.round(Number(paymentPayload.amount ?? 0)) !== Math.round(paymentPayload.expectedAmount)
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
  const createdTs = formatTimestamp(ticket.createdAt)
  const messages = ticket.messages ?? []

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('/tickets')}
          className="inline-flex items-center text-xs font-medium text-fg-muted transition-colors hover:text-fg"
        >
          ← Quay lại danh sách Ticket
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {!isTerminal && canManageTickets && (ticket.status === 'OPEN' || ticket.status === 'NEEDS_INFO') && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void updateTicketStatus(ticket._id, { status: 'IN_REVIEW' })}
              className="gap-1.5 btn btn-ghost"
            >
              <PlayCircle className="size-4 shrink-0" aria-hidden />
              <span>Đang xem xét</span>
            </button>
          )}

          {!isTerminal && canManageTickets && ticket.status !== 'APPROVED' && (
            <button
              type="button"
              disabled={submitting}
              onClick={() =>
                openActionDialog({
                  targetStatus: 'NEEDS_INFO',
                  title: 'Yêu cầu khách bổ sung thông tin',
                  description: 'Nội dung này sẽ hiển thị cho khách hàng để bổ sung thông tin.',
                  requireReason: true,
                  confirmLabel: 'Gửi yêu cầu bổ sung',
                  toneClass: 'btn-warning',
                })
              }
              className="gap-1.5 btn btn-warning"
            >
              <HelpCircle className="size-4 shrink-0" aria-hidden />
              <span>Yêu cầu bổ sung</span>
            </button>
          )}

          {!isTerminal && ticket.status !== 'APPROVED' && canApproveOrReject && (
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={() =>
                  openActionDialog({
                    targetStatus: 'APPROVED',
                    title:
                      ticket.type === 'PROFILE_CHANGE'
                        ? 'Duyệt & cập nhật thông tin khách hàng'
                        : ticket.type === 'PROJECT_CANCEL'
                          ? 'Duyệt & hủy dự án'
                          : ticket.type === 'INVOICE_PAYMENT'
                            ? 'Duyệt & xác nhận thanh toán hóa đơn'
                            : ticket.type === 'SERVICE_RENEW' || ticket.type === 'SERVICE_ADD'
                              ? 'Duyệt & xuất hóa đơn thanh toán'
                              : 'Duyệt ticket',
                    description:
                      ticket.type === 'PROFILE_CHANGE'
                        ? 'Khi duyệt, thông tin mới sẽ được áp dụng ngay cho khách hàng và đồng bộ các hóa đơn chưa thu (DRAFT/UNPAID).'
                        : ticket.type === 'PROJECT_CANCEL'
                          ? 'Khi duyệt, hệ thống kiểm tra lại toàn bộ gói đã hủy / hết hạn, sau đó chuyển dự án sang Đã hủy và hủy các hóa đơn chưa thu (nếu có).'
                          : ticket.type === 'INVOICE_PAYMENT'
                            ? paymentPayload?.paymentKind === 'BALANCE'
                              ? 'Khi duyệt, hệ thống sẽ ghi nhận thu đủ khoản chênh lệch của hóa đơn này và hoàn thành ticket.'
                              : 'Khi duyệt, hóa đơn sẽ được đánh dấu Đã thanh toán ngay (và tự kích hoạt dự án / tự gia hạn / thêm gói nếu có).'
                            : ticket.type === 'SERVICE_RENEW' || ticket.type === 'SERVICE_ADD'
                              ? `Khi duyệt, hệ thống sẽ xuất hóa đơn thanh toán theo giá danh mục hiện tại. Sau khi khách thanh toán (QR động SePay hoặc duyệt ticket QR tĩnh), hệ thống sẽ tự động ${
                                  ticket.type === 'SERVICE_RENEW' ? 'gia hạn gói' : 'thêm gói mới'
                                } và hoàn thành ticket.`
                              : 'Xác nhận duyệt yêu cầu này.',
                    requireReason: ticket.type === 'INVOICE_PAYMENT' && paymentAmountMismatch,
                    confirmLabel:
                      ticket.type === 'PROFILE_CHANGE'
                        ? 'Duyệt & Áp dụng'
                        : ticket.type === 'PROJECT_CANCEL'
                          ? 'Duyệt & Hủy dự án'
                          : ticket.type === 'INVOICE_PAYMENT'
                            ? 'Duyệt & Xác nhận đã thu'
                            : ticket.type === 'SERVICE_RENEW' || ticket.type === 'SERVICE_ADD'
                              ? 'Duyệt & Xuất hóa đơn'
                              : 'Duyệt ticket',
                    toneClass: ticket.type === 'PROJECT_CANCEL' ? 'btn-danger-solid' : 'btn-primary',
                  })
                }
                className="gap-1.5 btn btn-primary"
              >
                <CheckCircle2 className="size-4 shrink-0" aria-hidden />
                <span>
                  {ticket.type === 'PROFILE_CHANGE'
                    ? 'Duyệt & Áp dụng'
                    : ticket.type === 'PROJECT_CANCEL'
                      ? 'Duyệt & Hủy dự án'
                      : ticket.type === 'INVOICE_PAYMENT'
                        ? 'Duyệt & Xác nhận đã thu'
                        : ticket.type === 'SERVICE_RENEW' || ticket.type === 'SERVICE_ADD'
                          ? 'Duyệt & Xuất hóa đơn'
                          : 'Duyệt'}
                </span>
              </button>

              <button
                type="button"
                disabled={submitting}
                onClick={() =>
                  openActionDialog({
                    targetStatus: 'REJECTED',
                    title: 'Từ chối ticket',
                    description: 'Nhập lý do từ chối để khách hàng và đội ngũ nắm được.',
                    requireReason: true,
                    confirmLabel: 'Xác nhận từ chối',
                    toneClass: 'btn-danger-solid',
                  })
                }
                className="gap-1.5 btn btn-danger"
              >
                <XCircle className="size-4 shrink-0" aria-hidden />
                <span>Từ chối</span>
              </button>
            </>
          )}

          {ticket.status === 'APPROVED' &&
            !ticket.usedAt &&
            ['PROJECT_CREATE', 'SERVICE_ADD', 'SERVICE_RENEW', 'SERVICE_CANCEL'].includes(
              ticket.type
            ) &&
            (() => {
              const payload = (ticket.payload ?? {}) as ServiceTicketPayload
              if (
                (ticket.type === 'SERVICE_ADD' || ticket.type === 'SERVICE_RENEW') &&
                payload.invoiceNumber
              ) {
                return (
                  <Link
                    to={`/invoices?q=${encodeURIComponent(payload.invoiceNumber)}`}
                    className="gap-1.5 btn btn-ghost"
                  >
                    <span>Xem hóa đơn {payload.invoiceNumber}</span>
                    <ArrowRight className="size-4 shrink-0" aria-hidden />
                  </Link>
                )
              }
              let executeHref: string | null = null
              if (ticket.type === 'PROJECT_CREATE') {
                executeHref = `/projects?ticketId=${ticket._id}`
              } else if (ticket.project?._id) {
                const action =
                  ticket.type === 'SERVICE_CANCEL'
                    ? payload.action === 'UNDO_CANCEL'
                      ? 'UNDO_CANCEL'
                      : 'CANCEL'
                    : ticket.type
                executeHref = `/projects/${ticket.project._id}?execute=${action}&ticketId=${ticket._id}`
              }
              return executeHref ? (
                <Link to={executeHref} className="gap-1.5 btn btn-primary">
                  <span>Thực thi ngay</span>
                  <ArrowRight className="size-4 shrink-0" aria-hidden />
                </Link>
              ) : null
            })()}

          {ticket.status === 'APPROVED' &&
            canManageTickets &&
            ![
              'PROJECT_CREATE',
              'PROJECT_CANCEL',
              'SERVICE_ADD',
              'SERVICE_RENEW',
              'SERVICE_CANCEL',
            ].includes(ticket.type) && (
            <button
              type="button"
              disabled={submitting}
              onClick={() =>
                openActionDialog({
                  targetStatus: 'DONE',
                  title: 'Đánh dấu hoàn thành ticket',
                  description: 'Ghi chú kết quả xử lý (không bắt buộc).',
                  requireReason: false,
                  confirmLabel: 'Hoàn tất',
                  toneClass: 'btn-primary',
                })
              }
              className="gap-1.5 btn btn-primary"
            >
              <CheckCircle2 className="size-4 shrink-0" aria-hidden />
              <span>Hoàn tất</span>
            </button>
          )}

          {!isTerminal &&
            canManageTickets &&
            !ticket.usedAt &&
            (ticket.status !== 'APPROVED' || canApproveOrReject) && (
            <button
              type="button"
              disabled={submitting}
              onClick={() =>
                openActionDialog({
                  targetStatus: 'CANCELLED',
                  title: 'Hủy ticket',
                  description: 'Nhập lý do hủy ticket.',
                  requireReason: true,
                  confirmLabel: 'Xác nhận hủy',
                  toneClass: 'btn-danger-solid',
                })
              }
              className="gap-1.5 btn btn-ghost"
            >
              <XCircle className="size-4 shrink-0" aria-hidden />
              <span>Hủy ticket</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      {!isTerminal && ticket.status !== 'APPROVED' && isCreatorSelf && (
        <div className="alert-warning flex items-start gap-2.5 text-xs">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            Bạn là người tạo hộ ticket này. Theo quy tắc kiểm soát chéo, người duyệt hoặc từ chối
            phải là nhân sự khác.
          </span>
        </div>
      )}

      {!isTerminal && ticket.status !== 'APPROVED' && !isCreatorSelf && !hasApprovePermission && (
        <div className="rounded-xl border border-line bg-subtle/60 px-4 py-3 text-xs text-fg-soft">
          {ticket.type === 'PROFILE_CHANGE' ||
          ticket.type === 'PROJECT_CREATE' ||
          ticket.type === 'PROJECT_CANCEL'
            ? 'Loại ticket này chỉ Admin (hoặc người có quyền duyệt thông tin / dự án) mới được duyệt hoặc từ chối.'
            : ticket.type === 'INVOICE_PAYMENT'
              ? 'Chỉ Kĩ thuật phụ trách hóa đơn hoặc quản trị viên có quyền cập nhật thanh toán mới được duyệt yêu cầu này.'
              : isServicePayloadType
                ? 'Ticket dịch vụ chỉ Kĩ thuật phụ trách dự án hoặc quản trị viên mới được duyệt hoặc từ chối.'
                : 'Bạn không có quyền duyệt loại ticket này.'}
        </div>
      )}

      <Reveal>
        <div className="surface space-y-4 p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold text-fg-muted">
                  {ticket.ticketNumber}
                </span>
                <TicketTypeBadge type={ticket.type} />
                <TicketStatusBadge status={ticket.status} />
                {ticket.usedAt && (
                  <Badge tone="neutral" rounded="md" size="sm">
                    Đã sử dụng {formatTimestamp(ticket.usedAt).date}
                  </Badge>
                )}
                {ticket.createdByType === 'user' ? (
                  <Badge tone="info" rounded="md" size="sm">
                    Tạo hộ bởi {ticket.createdByUser?.displayName || 'Nhân viên'}
                    {ticket.createdByUser?.role
                      ? ` (${getRoleLabel(ticket.createdByUser.role)})`
                      : ''}
                  </Badge>
                ) : (
                  <Badge tone="neutral" rounded="md" size="sm">
                    Khách hàng tự gửi
                  </Badge>
                )}
              </div>
              <h1 className="text-xl font-semibold text-fg">{ticket.title}</h1>
            </div>

            <div className="text-right text-xs text-fg-muted">
              <div>
                Tạo lúc: {createdTs.date} {createdTs.time}
              </div>
              {ticket.reviewedBy && ticket.reviewedAt && (
                <div className="mt-1">
                  Xử lý: <strong className="text-fg">{ticket.reviewedBy.displayName}</strong> ·{' '}
                  {formatTimestamp(ticket.reviewedAt).date}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <span className="text-xs text-fg-muted">Khách hàng</span>
              <div className="mt-0.5 font-medium">
                {ticket.customer ? (
                  <Link
                    to={`/customers/${ticket.customer._id}`}
                    className="text-primary hover:underline"
                  >
                    {ticket.customer.fullName}
                  </Link>
                ) : (
                  '-'
                )}
              </div>
            </div>
            <div>
              <span className="text-xs text-fg-muted">Liên hệ</span>
              <div className="mt-0.5 text-fg-soft">
                {ticket.customer?.phone || '-'} · {ticket.customer?.email || '-'}
              </div>
            </div>
            <div>
              <span className="text-xs text-fg-muted">Dự án liên quan</span>
              <div className="mt-0.5">
                {ticket.project ? (
                  <Link
                    to={`/projects/${ticket.project._id}`}
                    className="font-medium text-primary hover:underline"
                  >
                    {ticket.project.projectName}
                  </Link>
                ) : (
                  <span className="text-fg-muted">Không gắn dự án</span>
                )}
              </div>
            </div>
          </div>

          {ticket.description && (
            <div className="rounded-xl border border-line bg-subtle/40 p-4 text-sm whitespace-pre-wrap text-fg-soft">
              {ticket.description}
            </div>
          )}

          {ticket.reviewNote && (
            <div className="rounded-xl border border-line bg-subtle/60 px-4 py-3 text-xs text-fg-soft">
              <strong className="text-fg">Ghi chú duyệt / yêu cầu: </strong>
              {ticket.reviewNote}
            </div>
          )}

          {ticket.closedReason && (
            <div className="rounded-xl border border-danger/25 bg-danger/5 px-4 py-3 text-xs text-danger">
              <strong>Lý do đóng / từ chối: </strong>
              {ticket.closedReason}
            </div>
          )}
        </div>
      </Reveal>

      {isServicePayloadType && servicePayload && (
        <Reveal delay={40}>
          <div className="surface space-y-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-fg">
                Chi tiết yêu cầu dịch vụ / dự án
              </h2>
              {ticket.type === 'SERVICE_CANCEL' && servicePayload.action && (
                <Badge
                  tone={servicePayload.action === 'UNDO_CANCEL' ? 'info' : 'warning'}
                  rounded="md"
                  size="sm"
                >
                  {servicePayload.action === 'UNDO_CANCEL'
                    ? 'Rút yêu cầu hủy gói'
                    : 'Yêu cầu hủy gói'}
                </Badge>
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
                  <span className="text-xs text-fg-muted">Phí làm web dự kiến</span>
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
                    <span className="text-xs text-fg-muted">Lý do hủy dự án</span>
                    <div className="mt-0.5 text-fg-soft">{servicePayload.reason}</div>
                  </div>
                )}
              </div>
            )}

            {Array.isArray(servicePayload.items) && servicePayload.items.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-135 text-left text-sm">
                  <thead className="table-head">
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
                  <tbody className="table-body">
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
                              {item.duration} {item.durationUnit ? periodLabel(item.durationUnit) : ''}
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
        <Reveal delay={40}>
          <div className="surface space-y-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-fg">
                  Thông tin thanh toán hóa đơn
                </h2>
                <Badge tone="info" rounded="md" size="sm">
                  {paymentPayload.invoiceNumber}
                </Badge>
                {paymentPayload.paymentKind === 'BALANCE' && (
                  <Badge tone="warning" rounded="md" size="sm">
                    Thanh toán chênh lệch
                  </Badge>
                )}
              </div>
              <Link
                to={`/invoices?q=${encodeURIComponent(paymentPayload.invoiceNumber)}`}
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
              >
                <span>Mở trang Hóa đơn</span>
                <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </div>

            {paymentAmountMismatch && (
              <div className="alert-warning text-xs">
                Lưu ý: Số tiền khách báo đã chuyển (
                <strong className="tabular-nums">
                  {formatVND(Number(paymentPayload.amount ?? 0))}
                </strong>
                ) khác số tiền hóa đơn cần thu (
                <strong className="tabular-nums">
                  {formatVND(Number(paymentPayload.expectedAmount ?? 0))}
                </strong>
                ). Vui lòng đối soát kỹ trước khi xác nhận.
              </div>
            )}

            <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <dt className="text-xs text-fg-muted">Số tiền cần thu</dt>
                <dd className="mt-0.5 font-semibold text-fg tabular-nums">
                  {formatVND(Number(paymentPayload.expectedAmount ?? 0))}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-fg-muted">Số tiền khách báo đã chuyển</dt>
                <dd
                  className={`mt-0.5 font-semibold tabular-nums ${
                    paymentAmountMismatch ? 'text-warning' : 'text-success'
                  }`}
                >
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
                  {paymentPayload.paidAt
                    ? new Date(paymentPayload.paidAt).toLocaleString('vi-VN')
                    : '-'}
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
                <dd className="mt-0.5 font-mono text-fg">
                  {paymentPayload.transactionRef || '-'}
                </dd>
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
        <Reveal delay={40}>
          <div className="surface space-y-3 p-6">
            <h2 className="text-base font-semibold text-fg">
              Chi tiết thông tin đề xuất thay đổi
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-120 text-left text-sm">
                <thead className="table-head">
                  <tr>
                    <th className="px-3 py-2 font-medium">Trường thông tin</th>
                    <th className="px-3 py-2 font-medium">Giá trị trước</th>
                    <th className="px-3 py-2 font-medium">Giá trị đề xuất mới</th>
                  </tr>
                </thead>
                <tbody className="table-body">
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

      <Reveal delay={80}>
        <div className="surface space-y-4 p-6">
          <h2 className="text-base font-semibold text-fg">Trao đổi &amp; Ghi chú nội bộ</h2>

          {messages.length === 0 ? (
            <p className="text-sm text-fg-muted">Chưa có tin nhắn trao đổi nào.</p>
          ) : (
            <div className="space-y-3">
              {messages.map((msg) => {
                const ts = formatTimestamp(msg.createdAt)
                if (msg.authorType === 'system') {
                  return (
                    <div
                      key={msg._id}
                      className="rounded-lg border border-line bg-subtle/50 px-3.5 py-2 text-xs text-fg-muted"
                    >
                      <span className="font-medium text-fg-soft">Hệ thống:</span> {msg.body} ·{' '}
                      <span>
                        {ts.date} {ts.time}
                      </span>
                    </div>
                  )
                }

                return (
                  <div
                    key={msg._id}
                    className={`rounded-xl border p-3.5 text-sm ${
                      msg.isInternalNote
                        ? 'border-warning/35 bg-warning/10'
                        : msg.authorType === 'customer'
                          ? 'border-primary/25 bg-primary/5'
                          : 'border-line bg-subtle/40'
                    }`}
                  >
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-fg">{msg.authorName}</strong>
                        {msg.authorType === 'customer' ? (
                          <Badge tone="info" rounded="md" size="sm">
                            Khách hàng
                          </Badge>
                        ) : (
                          <Badge tone="neutral" rounded="md" size="sm">
                            {msg.authorRole ? getRoleLabel(msg.authorRole) : 'Nhân sự'}
                          </Badge>
                        )}
                        {msg.isInternalNote && (
                          <Badge tone="warning" rounded="md" size="sm">
                            <EyeOff className="mr-1 size-3" aria-hidden />
                            Ghi chú nội bộ (khách không thấy)
                          </Badge>
                        )}
                      </div>
                      <span className="text-fg-muted tabular-nums">
                        {ts.date} {ts.time}
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap text-fg-soft">{msg.body}</p>
                  </div>
                )
              })}
            </div>
          )}

          {canManageTickets && (
            <form
              onSubmit={(e) => void handleSendMessage(e)}
              className="space-y-3 border-t border-line pt-4"
            >
              <textarea
                rows={3}
                value={messageBody}
                onChange={(e) => setMessageBody(e.target.value)}
                placeholder={
                  isTerminal || isInternalNote
                    ? 'Nhập ghi chú nội bộ (khách hàng sẽ không thấy)...'
                    : 'Nhập phản hồi gửi khách hàng...'
                }
                className="field"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                {isTerminal ? (
                  <span className="text-xs text-fg-muted">
                    Ticket đã kết thúc — chỉ có thể lưu ghi chú nội bộ.
                  </span>
                ) : (
                  <label className="flex items-center gap-2 text-xs font-medium text-fg-soft">
                    <input
                      type="checkbox"
                      checked={isInternalNote}
                      onChange={(e) => setIsInternalNote(e.target.checked)}
                    />
                    <span>Ghi chú nội bộ (khách không thấy)</span>
                  </label>
                )}

                <button
                  type="submit"
                  disabled={submitting || !messageBody.trim()}
                  className="gap-1.5 btn btn-primary"
                >
                  <Send className="size-4 shrink-0" aria-hidden />
                  <span>
                    {submitting
                      ? 'Đang gửi...'
                      : isTerminal || isInternalNote
                        ? 'Lưu ghi chú nội bộ'
                        : 'Gửi phản hồi'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      </Reveal>

      {dialog && (
        <FormModal
          title={dialog.title}
          description={dialog.description}
          onClose={() => setDialog(null)}
          maxWidth="max-w-md"
          busy={submitting}
        >
          <form onSubmit={(e) => void submitDialog(e)} className="space-y-3">
            {dialogError && (
              <div role="alert" className="alert-error py-2 text-xs">
                {dialogError}
              </div>
            )}
            <div>
              <label className="label" htmlFor="ticket-dialog-note">
                {dialog.requireReason ? 'Lý do / Nội dung *' : 'Ghi chú (không bắt buộc)'}
              </label>
              <textarea
                id="ticket-dialog-note"
                rows={3}
                required={dialog.requireReason}
                autoFocus
                value={dialogNote}
                onChange={(e) => {
                  setDialogNote(e.target.value)
                  setDialogError(null)
                }}
                className="field"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDialog(null)}
                disabled={submitting}
                className="btn btn-ghost text-sm"
              >
                Hủy
              </button>
              <button type="submit" disabled={submitting} className={`btn text-sm ${dialog.toneClass}`}>
                {submitting ? 'Đang xử lý...' : dialog.confirmLabel}
              </button>
            </div>
          </form>
        </FormModal>
      )}
    </div>
  )
}

export default TicketDetailPage
