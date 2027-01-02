import { CreditCard, ExternalLink } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Logo from '../../assets/Logo.png'
import { LoadingState } from '../LoadingState'
import { PortalModal } from '../PortalModal'
import { portalInvoiceService } from '../../services/portalInvoiceService'
import { getPortalSocket } from '../../services/socketClient'
import {
  PORTAL_INVOICE_STATUS_META,
  type PortalInvoice,
  type PortalInvoiceDetail,
} from '../../types/invoice'
import { getApiErrorMessage } from '../../utils/apiError'
import { formatDate, formatVND } from '../../utils/format'

interface Props {
  invoiceId: string
  initialInvoice?: PortalInvoice
  onClose: () => void
  onRequestPayment: (invoice: PortalInvoice) => void
}

export function InvoiceDetailModal({
  invoiceId,
  initialInvoice,
  onClose,
  onRequestPayment,
}: Props) {
  const [detail, setDetail] = useState<PortalInvoiceDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    const socket = getPortalSocket()
    const onInvoicePaid = (payload?: { invoiceId?: string }) => {
      if (String(payload?.invoiceId) === String(invoiceId)) {
        setReloadTick((t) => t + 1)
      }
    }
    socket.on('invoice:paid', onInvoicePaid)
    return () => {
      socket.off('invoice:paid', onInvoicePaid)
    }
  }, [invoiceId])

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoading(true)
      setError(null)
      try {
        const data = await portalInvoiceService.getInvoiceById(invoiceId)
        if (active) setDetail(data)
      } catch (err) {
        if (active) setError(getApiErrorMessage(err, 'Không tải được chi tiết hóa đơn'))
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [invoiceId, reloadTick])

  const invoice = detail || initialInvoice
  const statusMeta = invoice
    ? PORTAL_INVOICE_STATUS_META[invoice.paymentStatus] ?? PORTAL_INVOICE_STATUS_META.UNPAID
    : null
  const canPay =
    invoice &&
    !invoice.pendingPaymentTicket &&
    (((invoice.paymentStatus === 'DRAFT' || invoice.paymentStatus === 'UNPAID') &&
      invoice.total > 0) ||
      (invoice.paymentStatus === 'PAID' && invoice.balance > 0))

  return (
    <PortalModal
      title={invoice ? `Hóa đơn ${invoice.invoiceNumber}` : 'Chi tiết hóa đơn'}
      maxWidth="max-w-3xl"
      showHeader={false}
      ariaLabel={invoice ? `Hóa đơn ${invoice.invoiceNumber}` : 'Chi tiết hóa đơn'}
      onClose={onClose}
      bodyClassName="space-y-5 p-5 sm:p-7"
    >
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
          <div className="flex items-center gap-3">
            <img src={Logo} width={48} height={48} alt="IT VungTau Agency" className="size-12 shrink-0 rounded-full object-contain" />
            <div>
              <p className="text-xs font-semibold tracking-wider text-fg-muted uppercase">
                IT Vũng Tàu Agency
              </p>
              <h2 className="text-xl font-semibold text-fg">
                {invoice ? `Hóa đơn ${invoice.invoiceNumber}` : 'Chi tiết hóa đơn'}
              </h2>
              {invoice && (
                <p className="text-xs text-fg-muted">
                  {invoice.sourceType === 'RENEWAL'
                    ? 'Hóa đơn gia hạn dịch vụ'
                    : 'Hóa đơn dịch vụ'}
                  {' · '}
                  Ngày xuất: {formatDate(invoice.issuedAt)}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {statusMeta && (
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${statusMeta.className}`}
              >
                {statusMeta.label}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-fg-muted transition-colors hover:bg-hover hover:text-fg"
              aria-label="Đóng"
            >
              <span aria-hidden="true">✕</span>
            </button>
          </div>
        </div>

        {error && (
          <div role="alert" className="alert-error py-2 text-xs">
            {error}
          </div>
        )}

        {invoice ? (
          <>
            <div className="grid grid-cols-1 gap-4 rounded-xl border border-line bg-subtle/40 p-4 text-sm sm:grid-cols-2">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-fg-muted uppercase">Khách hàng</p>
                <p className="font-medium text-fg">{invoice.customerName}</p>
                {invoice.customerAddress && (
                  <p className="text-xs text-fg-soft">{invoice.customerAddress}</p>
                )}
                {(invoice.customerPhone || invoice.customerEmail) && (
                  <p className="text-xs text-fg-soft">
                    {[invoice.customerPhone, invoice.customerEmail].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-fg-muted uppercase">Dự án</p>
                <p className="font-medium text-fg">{invoice.projectName}</p>
                {invoice.paidAt && (
                  <p className="text-xs text-success">
                    Đã thanh toán ngày {formatDate(invoice.paidAt)}
                  </p>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-120 text-left text-sm">
                <thead className="border-b border-line bg-subtle text-xs text-fg-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">Mô tả</th>
                    <th className="px-3 py-2 text-center font-medium">Số lượng</th>
                    <th className="px-3 py-2 text-right font-medium">Đơn giá</th>
                    <th className="px-3 py-2 text-center font-medium">VAT</th>
                    <th className="px-3 py-2 text-right font-medium">Thành tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {invoice.items.map((item, idx) => (
                    <tr key={`${item.description}-${idx}`}>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-fg">{item.description}</div>
                        {(item.periodStart || item.periodEnd) && (
                          <div className="text-xs text-fg-muted">
                            {formatDate(item.periodStart)} – {formatDate(item.periodEnd)}
                          </div>
                        )}
                        {item.discountAmount > 0 && (
                          <div className="text-xs text-success">
                            Giảm giá: −{formatVND(item.discountAmount)}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center text-fg-soft">
                        {item.quantity} {item.unit}
                      </td>
                      <td className="px-3 py-2.5 text-right text-fg-soft tabular-nums">
                        {formatVND(item.unitPrice)}
                      </td>
                      <td className="px-3 py-2.5 text-center text-fg-soft tabular-nums">
                        {item.vatRate}%
                      </td>
                      <td className="px-3 py-2.5 text-right font-medium text-fg tabular-nums">
                        {formatVND(item.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="ml-auto w-full max-w-xs space-y-1.5 rounded-xl border border-line bg-subtle/40 p-4 text-sm">
              <div className="flex justify-between text-fg-soft">
                <span>Tạm tính</span>
                <span className="tabular-nums">{formatVND(invoice.subtotal)}</span>
              </div>
              {invoice.discountAmount > 0 && (
                <div className="flex justify-between text-success">
                  <span>Giảm giá</span>
                  <span className="tabular-nums">−{formatVND(invoice.discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between text-fg-soft">
                <span>Thuế VAT</span>
                <span className="tabular-nums">{formatVND(invoice.vatAmount)}</span>
              </div>
              <div className="flex justify-between border-t border-line pt-2 text-base font-semibold text-fg">
                <span>Tổng cộng</span>
                <span className="tabular-nums">{formatVND(invoice.total)}</span>
              </div>
              {invoice.paymentStatus === 'PAID' && invoice.balance > 0 && (
                <div className="flex justify-between text-xs font-semibold text-warning">
                  <span>Chênh lệch còn phải thanh toán</span>
                  <span className="tabular-nums">{formatVND(invoice.balance)}</span>
                </div>
              )}
              {invoice.paymentStatus === 'PAID' && invoice.balance < 0 && (
                <div className="flex justify-between text-xs font-semibold text-primary">
                  <span>Chênh lệch cần hoàn lại</span>
                  <span className="tabular-nums">{formatVND(Math.abs(invoice.balance))}</span>
                </div>
              )}
            </div>

            {loading && !detail && (
              <LoadingState
          variant="inline"
          label="Đang tải lịch sử điều chỉnh..."
          className="justify-start py-1"
        />
            )}

            {detail && detail.adjustments.length > 0 && (
              <div className="space-y-2 border-t border-line pt-4">
                <h3 className="text-xs font-semibold text-fg-muted uppercase">
                  Phiếu điều chỉnh hóa đơn
                </h3>
                <div className="space-y-1.5">
                  {detail.adjustments.map((adj) => (
                    <div
                      key={adj._id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-subtle/40 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-mono font-medium text-fg">
                          {adj.adjustmentNumber}
                        </span>
                        <span className="ml-2 text-fg-muted">{formatDate(adj.issuedAt)}</span>
                        {adj.reason && <p className="text-fg-soft">{adj.reason}</p>}
                      </div>
                      <span
                        className={`font-semibold tabular-nums ${
                          adj.delta.total >= 0 ? 'text-warning' : 'text-primary'
                        }`}
                      >
                        {adj.delta.total >= 0 ? '+' : ''}
                        {formatVND(adj.delta.total)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {detail && detail.settlements.length > 0 && (
              <div className="space-y-2 border-t border-line pt-4">
                <h3 className="text-xs font-semibold text-fg-muted uppercase">
                  Lịch sử thu / hoàn chênh lệch
                </h3>
                <div className="space-y-1.5">
                  {detail.settlements.map((st) => (
                    <div
                      key={st._id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-subtle/40 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="text-fg-muted">{formatDate(st.createdAt)}</span>
                        {st.note && <p className="text-fg-soft">{st.note}</p>}
                      </div>
                      <span className="font-semibold text-fg tabular-nums">
                        {st.amount >= 0 ? '+' : ''}
                        {formatVND(st.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              {invoice.pendingPaymentTicket ? (
                <Link
                  to={`/tickets/${invoice.pendingPaymentTicket._id}`}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                >
                  <span>
                    Đang chờ xác nhận thanh toán ({invoice.pendingPaymentTicket.ticketNumber})
                  </span>
                  <ExternalLink className="size-3.5" aria-hidden />
                </Link>
              ) : (
                <span />
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={onClose} className="btn btn-ghost">
                  Đóng
                </button>
                {canPay && (
                  <button
                    type="button"
                    onClick={() => onRequestPayment(invoice)}
                    className="btn btn-primary"
                  >
                    <CreditCard className="size-4 shrink-0" aria-hidden />
                    <span>
                      {invoice.paymentStatus === 'PAID' && invoice.balance > 0
                        ? 'Thanh toán chênh lệch'
                        : 'Gửi yêu cầu thanh toán'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </>
        ) : (
          <LoadingState variant="inline" label="Đang tải hóa đơn..." className="py-10" />
        )}
    </PortalModal>
  )
}
