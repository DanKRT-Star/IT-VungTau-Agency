import { CreditCard, ExternalLink, Eye, ReceiptText, Search } from 'lucide-react'
import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { InvoiceDetailModal } from '../components/Invoice/InvoiceDetailModal'
import { InvoiceQrPayModal } from '../components/Invoice/InvoiceQrPayModal'
import { Reveal } from '../components/Reveal'
import { portalInvoiceService } from '../services/portalInvoiceService'
import { getPortalSocket } from '../services/socketClient'
import {
  PORTAL_INVOICE_STATUS_META,
  type PortalInvoice,
  type PortalInvoiceSummary,
} from '../types/invoice'
import type { PaginationMeta } from '../types/ticket'
import { getApiErrorMessage } from '../utils/apiError'
import { formatDate, formatVND } from '../utils/format'

export function InvoicesPage() {
  const [searchParams] = useSearchParams()
  const urlQuery = searchParams.get('q') ?? ''
  return <InvoicesPageContent key={urlQuery} initialQuery={urlQuery} />
}

function InvoicesPageContent({ initialQuery }: { initialQuery: string }) {
  const navigate = useNavigate()
  const [invoices, setInvoices] = useState<PortalInvoice[]>([])
  const [summary, setSummary] = useState<PortalInvoiceSummary | null>(null)
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 20,
    total: 0,
    totalPages: 1,
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState(initialQuery)
  const [submittedQuery, setSubmittedQuery] = useState(initialQuery.trim())
  const [statusFilter, setStatusFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [selectedInvoice, setSelectedInvoice] = useState<PortalInvoice | null>(null)
  const [payingInvoice, setPayingInvoice] = useState<PortalInvoice | null>(null)

  const [refreshTick, setRefreshTick] = useState(0)

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1)
  }, [])

  useEffect(() => {
    const socket = getPortalSocket()
    let hasConnectedOnce = false
    const onConnect = () => {
      if (hasConnectedOnce) triggerRefresh()
      hasConnectedOnce = true
    }
    socket.on('connect', onConnect)
    socket.on('invoice:paid', triggerRefresh)
    if (socket.connected) hasConnectedOnce = true
    return () => {
      socket.off('connect', onConnect)
      socket.off('invoice:paid', triggerRefresh)
    }
  }, [triggerRefresh])

  useEffect(() => {
    let active = true
    const loadSummary = async () => {
      try {
        const data = await portalInvoiceService.fetchSummary()
        if (active) setSummary(data)
      } catch {
        // Bỏ qua lỗi summary để không che mất danh sách hóa đơn chính
      }
    }
    void loadSummary()
    return () => {
      active = false
    }
  }, [refreshTick])

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoading(true)
      setError(null)
      try {
        const res = await portalInvoiceService.fetchInvoices({
          page,
          pageSize: 20,
          ...(submittedQuery ? { q: submittedQuery } : {}),
          ...(statusFilter !== 'all' ? { paymentStatus: statusFilter } : {}),
        })
        if (!active) return
        setInvoices(res.data)
        if (res.pagination) setPagination(res.pagination)
      } catch (err) {
        if (!active) return
        setError(getApiErrorMessage(err, 'Không tải được danh sách hóa đơn'))
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [page, submittedQuery, statusFilter, refreshTick])

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    setPage(1)
    setSubmittedQuery(query.trim())
  }

  return (
    <div className="space-y-5">
      <Reveal>
        <div className="surface p-5">
          <h1 className="text-xl font-semibold text-fg">Hóa đơn của tôi</h1>
          <p className="mt-1 text-sm text-fg-muted">
            Xem chi tiết các hóa đơn dịch vụ và gửi yêu cầu xác nhận thanh toán cho đội ngũ.
          </p>
        </div>
      </Reveal>

      {summary && (
        <Reveal delay={50}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="surface p-4">
            <div className="text-xs text-fg-muted">Tổng hóa đơn</div>
            <div className="mt-1 text-2xl font-semibold text-fg tabular-nums">
              {summary.totalInvoices}
            </div>
          </div>
          <div className="surface p-4">
            <div className="text-xs text-fg-muted">Chưa thanh toán</div>
            <div className="mt-1 text-2xl font-semibold text-warning tabular-nums">
              {summary.unpaidCount}
            </div>
          </div>
          <div className="surface p-4">
            <div className="text-xs text-fg-muted">Cần thanh toán</div>
            <div className="mt-1 text-lg font-semibold text-warning tabular-nums">
              {formatVND(summary.unpaidAmount)}
            </div>
          </div>
          <div className="surface p-4">
            <div className="text-xs text-fg-muted">Đã thanh toán</div>
            <div className="mt-1 text-2xl font-semibold text-success tabular-nums">
              {summary.paidCount}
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
              placeholder="Tìm theo mã hóa đơn hoặc tên dự án..."
              aria-label="Tìm theo mã hóa đơn hoặc tên dự án"
              className="field pl-9"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value)
              setPage(1)
            }}
            className="field sm:w-48"
            aria-label="Lọc theo trạng thái thanh toán"
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="UNPAID">Chưa thanh toán</option>
            <option value="PAID">Đã thanh toán</option>
            <option value="VOID">Đã hủy</option>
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
        <div className="space-y-3" role="status" aria-label="Đang tải danh sách hóa đơn">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="surface flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center"
            >
              <div className="flex-1 space-y-2">
                <div className="flex gap-2">
                  <div className="shimmer h-4 w-32 rounded" />
                  <div className="shimmer h-4 w-24 rounded-full" />
                </div>
                <div className="shimmer h-5 w-52 rounded" />
                <div className="shimmer h-3.5 w-40 rounded" />
              </div>
              <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                <div className="shimmer h-5 w-28 rounded" />
                <div className="shimmer h-8 w-36 rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      ) : invoices.length === 0 ? (
        <div className="surface flex flex-col items-center justify-center gap-2 p-10 text-center">
          <ReceiptText className="size-8 text-fg-muted" aria-hidden />
          <h2 className="text-base font-semibold text-fg">Chưa có hóa đơn phù hợp</h2>
          <p className="text-sm text-fg-muted">
            Khi dự án hoặc gói dịch vụ phát sinh hóa đơn, danh sách sẽ hiển thị tại đây.
          </p>
        </div>
      ) : (
        <Reveal delay={120}>
          <div className="space-y-3">
          {invoices.map((invoice, idx) => {
            const meta =
              PORTAL_INVOICE_STATUS_META[invoice.paymentStatus] ??
              PORTAL_INVOICE_STATUS_META.UNPAID
            const hasBalanceDue = invoice.paymentStatus === 'PAID' && invoice.balance > 0
            const canPay =
              !invoice.pendingPaymentTicket &&
              (((invoice.paymentStatus === 'DRAFT' || invoice.paymentStatus === 'UNPAID') &&
                invoice.total > 0) ||
                hasBalanceDue)

            return (
              <div
                key={invoice._id}
                style={{ '--i': Math.min(idx, 10) } as CSSProperties}
                className="surface row-in flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-fg">
                      {invoice.invoiceNumber}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${meta.className}`}
                    >
                      {meta.label}
                    </span>
                    {invoice.paymentStatus === 'DRAFT' && (
                      <span className="rounded-md border border-primary/25 bg-primary/8 px-2 py-0.5 text-[11px] font-medium text-primary">
                        Chờ kích hoạt dự án
                      </span>
                    )}
                    {invoice.pendingActionType && !invoice.pendingActionApplied && invoice.paymentStatus !== 'VOID' && (
                      <span className="rounded-md border border-primary/25 bg-primary/8 px-2 py-0.5 text-[11px] font-medium text-primary">
                        {invoice.pendingActionType === 'SERVICE_RENEW'
                          ? 'Thanh toán xong tự gia hạn'
                          : 'Thanh toán xong tự thêm gói'}
                      </span>
                    )}
                    {invoice.pendingActionType && invoice.pendingActionApplied && (
                      <Link
                        to="/services"
                        className="rounded-md border border-success/30 bg-success/10 px-2 py-0.5 text-[11px] font-medium text-success hover:underline"
                      >
                        {invoice.pendingActionType === 'SERVICE_RENEW'
                          ? 'Đã tự động gia hạn · Xem dịch vụ →'
                          : 'Đã tự động thêm gói · Xem dịch vụ →'}
                      </Link>
                    )}
                    {invoice.pendingPaymentTicket && (
                      <Link
                        to={`/tickets/${invoice.pendingPaymentTicket._id}`}
                        className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary hover:underline"
                      >
                        <span>Chờ xác nhận ({invoice.pendingPaymentTicket.ticketNumber})</span>
                        <ExternalLink className="size-3" aria-hidden />
                      </Link>
                    )}
                  </div>

                  <h2 className="truncate text-base font-semibold text-fg">
                    {invoice.projectName}
                  </h2>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-muted">
                    <span>
                      {invoice.sourceType === 'RENEWAL' ? 'Gia hạn dịch vụ' : 'Đăng ký mới'}
                    </span>
                    <span>Ngày xuất: {formatDate(invoice.issuedAt)}</span>
                    {invoice.paidAt && (
                      <span className="text-success">
                        Thanh toán: {formatDate(invoice.paidAt)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                  <div className="text-left sm:text-right">
                    <div className="text-base font-semibold text-fg tabular-nums">
                      {formatVND(invoice.total)}
                    </div>
                    {hasBalanceDue && (
                      <div className="text-xs font-medium text-warning tabular-nums">
                        Còn phải thu: {formatVND(invoice.balance)}
                      </div>
                    )}
                    {invoice.paymentStatus === 'PAID' && invoice.balance < 0 && (
                      <div className="text-xs font-medium text-primary tabular-nums">
                        Cần hoàn lại: {formatVND(Math.abs(invoice.balance))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedInvoice(invoice)}
                      className="btn btn-ghost"
                    >
                      <Eye className="size-4 shrink-0" aria-hidden />
                      <span>Xem hóa đơn</span>
                    </button>
                    {canPay && (
                      <button
                        type="button"
                        onClick={() => setPayingInvoice(invoice)}
                        className="btn btn-primary"
                      >
                        <CreditCard className="size-4 shrink-0" aria-hidden />
                        <span>{hasBalanceDue ? 'Thanh toán chênh lệch' : 'Thanh toán'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )
          })}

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

      {selectedInvoice && (
        <InvoiceDetailModal
          invoiceId={selectedInvoice._id}
          initialInvoice={selectedInvoice}
          onClose={() => setSelectedInvoice(null)}
          onRequestPayment={(inv) => {
            setSelectedInvoice(null)
            setPayingInvoice(inv)
          }}
        />
      )}

      {payingInvoice && (
        <InvoiceQrPayModal
          invoice={payingInvoice}
          onClose={() => setPayingInvoice(null)}
          onPaid={triggerRefresh}
          onTicketCreated={(created) => {
            setPayingInvoice(null)
            navigate(`/tickets/${created._id}`)
          }}
        />
      )}
    </div>
  )
}

export default InvoicesPage
