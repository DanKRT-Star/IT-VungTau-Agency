import { Check, CheckCircle2, Copy, Info, Loader2, QrCode, ReceiptText } from 'lucide-react'
import QRCode from 'qrcode'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { PortalModal } from '../PortalModal'
import { portalInvoiceService } from '../../services/portalInvoiceService'
import { portalTicketService } from '../../services/portalTicketService'
import { getPortalSocket } from '../../services/socketClient'
import type {
  PortalInvoice,
  PortalPaymentAvailability,
  PortalPaymentIntent,
} from '../../types/invoice'
import type { PortalTicket } from '../../types/ticket'
import { getApiErrorMessage, getErrorStatus } from '../../utils/apiError'
import { formatVND } from '../../utils/format'
import { InvoicePaymentForm, type InvoicePaymentFormValues } from './InvoicePaymentForm'

// Lazy-load ảnh QR tĩnh để không làm nặng bundle khi khách thanh toán QR tự động
const STATIC_QR_LOADERS = import.meta.glob<string>(
  '../../assets/static-qr.{png,jpg,jpeg,webp}',
  { import: 'default' }
)

interface Props {
  invoice: PortalInvoice
  onClose: () => void
  onTicketCreated: (ticket: PortalTicket) => void
  onPaid: () => void
}

function CopyRow({
  label,
  value,
  copyValue,
  mono = false,
}: {
  label: string
  value: string
  copyValue?: string
  mono?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    },
    []
  )

  const canCopy = copyValue !== undefined ? copyValue.length > 0 : value.length > 0

  const handleCopy = async () => {
    if (!canCopy) return
    try {
      await navigator.clipboard.writeText(copyValue ?? value)
      setCopied(true)
      toast.success(`Đã sao chép ${label.toLowerCase()}`)
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 1600)
    } catch {
      toast.error('Không sao chép được, vui lòng bôi đen để copy.')
    }
  }

  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-subtle/50 px-3 py-2 text-xs">
      <div className="min-w-0">
        <div className="text-[11px] text-fg-muted">{label}</div>
        <div className={`truncate font-semibold text-fg ${mono ? 'font-mono' : ''}`}>
          {value || '-'}
        </div>
      </div>
      {canCopy && (
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[11px] font-medium text-fg-soft transition-colors hover:bg-hover hover:text-fg"
          aria-label={`Sao chép ${label}`}
        >
          {copied ? (
            <Check className="size-3.5 text-success" aria-hidden />
          ) : (
            <Copy className="size-3.5" aria-hidden />
          )}
          <span>{copied ? 'Đã chép' : 'Copy'}</span>
        </button>
      )}
    </div>
  )
}

export function InvoiceQrPayModal({ invoice, onClose, onTicketCreated, onPaid }: Props) {
  const isBalancePayment = invoice.paymentStatus === 'PAID' && invoice.balance > 0
  const expectedAmount = Math.round(isBalancePayment ? invoice.balance : invoice.total)
  const defaultStaticMemo = `Thanh toan ${invoice.invoiceNumber}`

  const mountedRef = useRef(true)
  const intentInFlightRef = useRef(false)
  const initialSettlementCountRef = useRef<number | null>(null)

  const isVoidInvoice = invoice.paymentStatus === 'VOID'
  const [config, setConfig] = useState<PortalPaymentAvailability | null>(null)
  const [configLoading, setConfigLoading] = useState(!isVoidInvoice)
  const [configError, setConfigError] = useState<string | null>(null)
  const [tab, setTab] = useState<'auto' | 'static'>('auto')
  const [intent, setIntent] = useState<PortalPaymentIntent | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [staticQrSrc, setStaticQrSrc] = useState<string | null>(null)
  const [intentLoading, setIntentLoading] = useState(false)
  const [intentError, setIntentError] = useState<string | null>(null)
  const [pollingStoppedReason, setPollingStoppedReason] = useState<string | null>(null)
  const [paidSuccess, setPaidSuccess] = useState<{ amount: number } | null>(null)

  const [showTicketForm, setShowTicketForm] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // Ghi nhận số lần thu/hoàn ban đầu để kiểm tra thanh toán BALANCE chính xác
  useEffect(() => {
    if (!isBalancePayment || isVoidInvoice) return
    let active = true
    void portalInvoiceService
      .getInvoiceById(invoice._id)
      .then((detail) => {
        if (active) initialSettlementCountRef.current = detail.settlements.length
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [invoice._id, isBalancePayment, isVoidInvoice])

  // Lazy load ảnh QR tĩnh khi chuyển sang tab static
  useEffect(() => {
    if (tab !== 'static' || staticQrSrc) return
    const loader = Object.values(STATIC_QR_LOADERS)[0]
    if (!loader) return
    let active = true
    void loader()
      .then((url) => {
        if (active) setStaticQrSrc(url)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [tab, staticQrSrc])

  const loadDynamicIntent = useCallback(async () => {
    if (intentInFlightRef.current) return
    intentInFlightRef.current = true
    setIntentLoading(true)
    setIntentError(null)
    try {
      const data = await portalInvoiceService.createPaymentIntent(invoice._id)
      const dataUrl = await QRCode.toDataURL(data.vietqrPayload, {
        width: 280,
        margin: 2,
        errorCorrectionLevel: 'M',
      })
      if (!mountedRef.current) return
      setIntent(data)
      setQrDataUrl(dataUrl)
      setConfig(data.availability)
    } catch (err) {
      if (!mountedRef.current) return
      setIntentError(getApiErrorMessage(err, 'Không tạo được mã QR thanh toán tự động'))
      setTab('static')
      if (getErrorStatus(err) === 409) {
        void portalInvoiceService
          .fetchPaymentConfig()
          .then((fresh) => {
            if (mountedRef.current) setConfig(fresh)
          })
          .catch(() => {})
      }
    } finally {
      intentInFlightRef.current = false
      if (mountedRef.current) setIntentLoading(false)
    }
  }, [invoice._id])

  useEffect(() => {
    if (isVoidInvoice) return
    let active = true
    const init = async () => {
      setConfigLoading(true)
      setConfigError(null)
      try {
        const cfg = await portalInvoiceService.fetchPaymentConfig()
        if (!active) return
        setConfig(cfg)
        if (cfg.autoQrEnabled) {
          setTab('auto')
          await loadDynamicIntent()
        } else {
          setTab('static')
        }
      } catch (err) {
        if (!active) return
        setConfigError(getApiErrorMessage(err, 'Không tải được thông tin thanh toán ngân hàng.'))
        setTab('static')
      } finally {
        if (active) setConfigLoading(false)
      }
    }
    void init()
    return () => {
      active = false
    }
  }, [loadDynamicIntent, isVoidInvoice])

  // Lắng nghe xác nhận tự động qua Socket.io (kèm kiểm tra dự phòng mỗi 12 giây)
  useEffect(() => {
    if (isVoidInvoice || paidSuccess || pollingStoppedReason) return
    const socket = getPortalSocket()
    const expectedKind = isBalancePayment ? 'BALANCE' : 'INVOICE'
    const onInvoicePaid = (payload: {
      invoiceId?: string
      amount?: number
      paymentKind?: string
    }) => {
      if (String(payload?.invoiceId) !== String(invoice._id)) return
      if (payload?.paymentKind && payload.paymentKind !== expectedKind) return
      setPaidSuccess({ amount: Number(payload?.amount ?? expectedAmount) })
      onPaid()
    }
    socket.on('invoice:paid', onInvoicePaid)

    let timer: number | null = null
    if (tab === 'auto' && intent) {
      timer = window.setInterval(() => {
        void portalInvoiceService
          .getInvoiceById(invoice._id)
          .then((detail) => {
            if (!mountedRef.current) return
            if (detail.paymentStatus === 'VOID') {
              setPollingStoppedReason('Hóa đơn này đã bị hủy, vui lòng ngừng chuyển khoản.')
              return
            }
            const done = isBalancePayment
              ? detail.paymentStatus === 'PAID' &&
                detail.balance <= 0 &&
                (initialSettlementCountRef.current === null ||
                  detail.settlements.length > initialSettlementCountRef.current)
              : detail.paymentStatus === 'PAID'
            if (done) {
              setPaidSuccess({ amount: expectedAmount })
              onPaid()
            }
          })
          .catch((err) => {
            if (!mountedRef.current) return
            const status = getErrorStatus(err)
            if (status === 401 || status === 403 || status === 404) {
              setPollingStoppedReason('Không thể tiếp tục kiểm tra trạng thái hóa đơn này.')
            }
          })
      }, 12000)
    }

    return () => {
      socket.off('invoice:paid', onInvoicePaid)
      if (timer !== null) window.clearInterval(timer)
    }
  }, [isVoidInvoice, paidSuccess, pollingStoppedReason, invoice._id, expectedAmount, isBalancePayment, tab, intent, onPaid])

  const staticBank = useMemo(
    () =>
      config?.staticBank ?? {
        bankName: '',
        accountNo: '',
        accountName: '',
      },
    [config]
  )

  const handleSubmitTicket = async (values: InvoicePaymentFormValues): Promise<string | null> => {
    setSubmitting(true)
    try {
      const created = await portalTicketService.createTicket({
        type: 'INVOICE_PAYMENT',
        title: isBalancePayment
          ? `Xác nhận thanh toán chênh lệch hóa đơn ${invoice.invoiceNumber}`
          : `Xác nhận thanh toán hóa đơn ${invoice.invoiceNumber}`,
        description: values.description,
        payload: {
          invoiceId: invoice._id,
          paymentMethod: values.paymentMethod,
          amount: values.amount,
          paidAt: values.paidAt,
          bankName: values.bankName,
          senderName: values.senderName,
          senderAccountLast4: values.senderAccountLast4,
          transactionRef: values.transactionRef,
          transferNote: values.transferNote,
          proofUrl: values.proofUrl,
        },
      })
      toast.success('Đã gửi yêu cầu xác nhận thanh toán')
      onTicketCreated(created)
      return null
    } catch (err) {
      return getApiErrorMessage(err, 'Không thể gửi yêu cầu thanh toán')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <PortalModal
      title={`Thanh toán hóa đơn ${invoice.invoiceNumber}`}
      description={`Dự án: ${invoice.projectName} · ${
        isBalancePayment ? 'Khoản chênh lệch cần thu' : 'Tổng cần thanh toán'
      }: ${formatVND(expectedAmount)}`}
      maxWidth="max-w-2xl"
      busy={submitting}
      onClose={onClose}
      bodyClassName="space-y-4 p-5 sm:p-6"
    >
      {isVoidInvoice ? (
        <div role="alert" className="alert-error space-y-3 py-5 text-center">
          <p className="text-sm font-semibold">Hóa đơn này đã bị hủy</p>
          <p className="text-xs text-fg-soft">
            Vui lòng không chuyển khoản cho hóa đơn {invoice.invoiceNumber}. Nếu cần hỗ trợ, hãy
            liên hệ đội ngũ qua mục Trao đổi.
          </p>
          <button type="button" onClick={onClose} className="btn btn-ghost">
            Đóng
          </button>
        </div>
      ) : paidSuccess ? (
        <div className="space-y-4 py-6 text-center">
          <CheckCircle2 className="mx-auto size-12 text-success" aria-hidden />
          <div>
            <h3 className="text-lg font-semibold text-fg">Thanh toán đã được xác nhận!</h3>
            <p className="mt-1 text-sm text-fg-soft">
              Hệ thống đã ghi nhận tự động{' '}
              <strong className="tabular-nums">{formatVND(paidSuccess.amount)}</strong> cho hóa
              đơn <span className="font-mono font-semibold">{invoice.invoiceNumber}</span>.
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn btn-primary">
            Hoàn tất
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-subtle/50 p-1">
            <button
              type="button"
              disabled={!configLoading && !config?.autoQrEnabled}
              onClick={() => {
                setTab('auto')
                if (!intent && !intentLoading) void loadDynamicIntent()
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                tab === 'auto'
                  ? 'bg-surface text-primary shadow-xs'
                  : 'text-fg-muted hover:text-fg disabled:cursor-not-allowed disabled:opacity-50'
              }`}
            >
              <QrCode className="size-4 shrink-0" aria-hidden />
              <span>QR tự động</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('static')}
              className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                tab === 'static'
                  ? 'bg-surface text-primary shadow-xs'
                  : 'text-fg-muted hover:text-fg'
              }`}
            >
              <ReceiptText className="size-4 shrink-0" aria-hidden />
              <span>QR tĩnh / Thủ công</span>
            </button>
          </div>

          {pollingStoppedReason && (
            <div role="alert" className="alert-error py-2 text-xs">
              {pollingStoppedReason}
            </div>
          )}

          {configLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-fg-muted">
              <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
              <span>Đang tải phương thức thanh toán...</span>
            </div>
          ) : tab === 'auto' ? (
            <div className="space-y-4">
              {intentError && (
                <div role="alert" className="alert-error py-2 text-xs">
                  {intentError}
                </div>
              )}

              {intentLoading || !intent || !qrDataUrl ? (
                <div className="flex items-center justify-center gap-2 py-12 text-sm text-fg-muted">
                  <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
                  <span>Đang tạo mã VietQR...</span>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-[240px_1fr] sm:items-start">
                  <div className="flex flex-col items-center gap-2.5 text-center">
                    <div className="rounded-xl border border-line bg-white p-3.5">
                      <img
                        src={qrDataUrl}
                        width={208}
                        height={208}
                        alt={`Mã VietQR thanh toán ${invoice.invoiceNumber}`}
                        className="size-52 object-contain"
                      />
                    </div>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-[11px] font-medium text-primary">
                      <Loader2 className="size-3 animate-spin" aria-hidden />
                      Đang chờ nhận tiền tự động...
                    </span>
                  </div>

                  <div className="space-y-2">
                    <CopyRow label="Ngân hàng" value={intent.bankName} />
                    <CopyRow label="Số tài khoản nhận (VA)" value={intent.accountNo} mono />
                    {intent.accountName && (
                      <CopyRow label="Chủ tài khoản" value={intent.accountName} />
                    )}
                    <CopyRow
                      label="Số tiền chính xác"
                      value={formatVND(intent.expectedAmount)}
                      copyValue={String(intent.expectedAmount)}
                      mono
                    />
                    <CopyRow
                      label="Nội dung chuyển khoản (bắt buộc giữ nguyên)"
                      value={intent.paymentCode}
                      mono
                    />
                    <p className="pt-1 text-[11px] leading-relaxed text-fg-muted">
                      Quét bằng app ngân hàng để tự điền số tiền và nội dung. Hóa đơn sẽ tự
                      động chuyển sang <strong>Đã thanh toán</strong> sau vài giây khi tiền về.
                    </p>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {configError && (
                <div role="alert" className="alert-error py-2 text-xs">
                  {configError}
                </div>
              )}

              {intentError && (
                <div role="alert" className="alert-warning py-2 text-xs">
                  {intentError}
                </div>
              )}

              {config && !config.autoQrEnabled && config.disabledReason && (
                <div className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-xs text-warning">
                  <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>{config.disabledReason}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[220px_1fr] sm:items-start">
                <div className="flex flex-col items-center justify-center rounded-xl border border-line bg-white p-3 text-center">
                  {staticQrSrc ? (
                    <img
                      src={staticQrSrc}
                      width={192}
                      height={192}
                      alt="Mã QR chuyển khoản tĩnh"
                      className="size-48 object-contain"
                    />
                  ) : (
                    <div className="flex size-48 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong bg-subtle p-4 text-xs text-fg-muted">
                      <QrCode className="size-8 text-fg-muted" aria-hidden />
                      <span>Chưa có ảnh QR tĩnh.</span>
                      <span className="text-[11px]">
                        Bạn có thể nhập trực tiếp thông tin ngân hàng bên cạnh.
                      </span>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <CopyRow
                    label="Ngân hàng"
                    value={staticBank.bankName || 'Chưa cấu hình (liên hệ hỗ trợ)'}
                    copyValue={staticBank.bankName || ''}
                  />
                  <CopyRow
                    label="Số tài khoản"
                    value={staticBank.accountNo || 'Chưa cấu hình'}
                    copyValue={staticBank.accountNo || ''}
                    mono
                  />
                  {staticBank.accountName && (
                    <CopyRow label="Chủ tài khoản" value={staticBank.accountName} />
                  )}
                  <CopyRow
                    label="Số tiền"
                    value={formatVND(expectedAmount)}
                    copyValue={String(expectedAmount)}
                    mono
                  />
                  <CopyRow label="Nội dung chuyển khoản" value={defaultStaticMemo} mono />
                </div>
              </div>

              {!showTicketForm ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-subtle/40 px-4 py-3 text-xs">
                  <span className="text-fg-soft">
                    Sau khi chuyển khoản thủ công, vui lòng gửi yêu cầu để Admin kiểm tra và
                    xác nhận hóa đơn.
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowTicketForm(true)}
                    className="btn btn-primary mx-auto"
                  >
                    Gửi xác nhận
                  </button>
                </div>
              ) : (
                <div className="border-t border-line pt-4">
                  <InvoicePaymentForm
                    invoiceNumber={invoice.invoiceNumber}
                    defaultAmount={expectedAmount}
                    defaultBankName={staticBank.bankName}
                    defaultTransferNote={defaultStaticMemo}
                    heading="Gửi yêu cầu đối soát thanh toán (tạo ticket)"
                    submitting={submitting}
                    submitLabel="Gửi yêu cầu xác nhận"
                    cancelLabel="Ẩn form"
                    onCancel={() => setShowTicketForm(false)}
                    onSubmit={handleSubmitTicket}
                  />
                </div>
              )}
            </div>
          )}
        </>
      )}
    </PortalModal>
  )
}
