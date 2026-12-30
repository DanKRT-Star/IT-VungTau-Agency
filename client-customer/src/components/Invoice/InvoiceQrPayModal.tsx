import {
  Check,
  CheckCircle2,
  Copy,
  Info,
  Loader2,
  QrCode,
  ReceiptText,
  X,
} from 'lucide-react'
import QRCode from 'qrcode'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import { portalInvoiceService } from '../../services/portalInvoiceService'
import { portalTicketService } from '../../services/portalTicketService'
import { getPortalSocket } from '../../services/socketClient'
import type {
  PortalInvoice,
  PortalPaymentAvailability,
  PortalPaymentIntent,
} from '../../types/invoice'
import type { InvoicePaymentMethod, PortalTicket } from '../../types/ticket'
import { getApiErrorMessage } from '../../utils/apiError'
import { formatVND } from '../../utils/format'

// Tự động nhận ảnh QR tĩnh khi bạn thả file static-qr.png / .jpg / .jpeg / .webp vào client-customer/src/assets/
const STATIC_QR_MODULES = import.meta.glob<string>(
  '../../assets/static-qr.{png,jpg,jpeg,webp}',
  { eager: true, import: 'default' }
)
const STATIC_QR_SRC = Object.values(STATIC_QR_MODULES)[0] ?? null

interface Props {
  invoice: PortalInvoice
  onClose: () => void
  onTicketCreated: (ticket: PortalTicket) => void
  onPaid: () => void
}

const toLocalDateTimeInput = () => {
  const date = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`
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
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(copyValue ?? value)
      setCopied(true)
      toast.success(`Đã sao chép ${label.toLowerCase()}`)
      window.setTimeout(() => setCopied(false), 1600)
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
      {value && (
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

  const [config, setConfig] = useState<PortalPaymentAvailability | null>(null)
  const [configLoading, setConfigLoading] = useState(true)
  const [tab, setTab] = useState<'auto' | 'static'>('auto')
  const [intent, setIntent] = useState<PortalPaymentIntent | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [intentLoading, setIntentLoading] = useState(false)
  const [intentError, setIntentError] = useState<string | null>(null)
  const [paidSuccess, setPaidSuccess] = useState<{ amount: number } | null>(null)

  // Form gửi ticket cho nhánh QR tĩnh / thủ công
  const [showTicketForm, setShowTicketForm] = useState(false)
  const [paymentMethod, setPaymentMethod] = useState<InvoicePaymentMethod>('BANK_TRANSFER')
  const [amount, setAmount] = useState(String(expectedAmount > 0 ? expectedAmount : ''))
  const [paidAt, setPaidAt] = useState(() => toLocalDateTimeInput())
  const [bankName, setBankName] = useState('')
  const [senderName, setSenderName] = useState('')
  const [senderAccountLast4, setSenderAccountLast4] = useState('')
  const [transactionRef, setTransactionRef] = useState('')
  const [transferNote, setTransferNote] = useState(defaultStaticMemo)
  const [proofUrl, setProofUrl] = useState('')
  const [description, setDescription] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose, submitting])

  const loadDynamicIntent = useCallback(async () => {
    setIntentLoading(true)
    setIntentError(null)
    try {
      const data = await portalInvoiceService.createPaymentIntent(invoice._id)
      const dataUrl = await QRCode.toDataURL(data.vietqrPayload, {
        width: 280,
        margin: 2,
        errorCorrectionLevel: 'M',
      })
      setIntent(data)
      setQrDataUrl(dataUrl)
      setConfig(data.availability)
    } catch (err) {
      setIntentError(getApiErrorMessage(err, 'Không tạo được mã QR thanh toán tự động'))
      setTab('static')
    } finally {
      setIntentLoading(false)
    }
  }, [invoice._id])

  useEffect(() => {
    let active = true
    const init = async () => {
      setConfigLoading(true)
      try {
        const cfg = await portalInvoiceService.fetchPaymentConfig()
        if (!active) return
        setConfig(cfg)
        if (cfg.staticBank.bankName) {
          setBankName((prev) => prev || cfg.staticBank.bankName)
        }
        if (cfg.autoQrEnabled) {
          setTab('auto')
          await loadDynamicIntent()
        } else {
          setTab('static')
        }
      } catch {
        if (!active) return
        setTab('static')
      } finally {
        if (active) setConfigLoading(false)
      }
    }
    void init()
    return () => {
      active = false
    }
  }, [loadDynamicIntent])

  // Lắng nghe xác nhận tự động qua Socket.io (kèm kiểm tra dự phòng mỗi 12 giây)
  useEffect(() => {
    if (paidSuccess) return
    const socket = getPortalSocket()
    const onInvoicePaid = (payload: { invoiceId?: string; amount?: number }) => {
      if (String(payload?.invoiceId) === String(invoice._id)) {
        setPaidSuccess({ amount: Number(payload?.amount ?? expectedAmount) })
        onPaid()
      }
    }
    socket.on('invoice:paid', onInvoicePaid)

    let timer: number | null = null
    if (tab === 'auto' && intent) {
      timer = window.setInterval(() => {
        void portalInvoiceService
          .getInvoiceById(invoice._id)
          .then((detail) => {
            const done = isBalancePayment
              ? detail.balance <= 0
              : detail.paymentStatus === 'PAID'
            if (done) {
              setPaidSuccess({ amount: expectedAmount })
              onPaid()
            }
          })
          .catch(() => {})
      }, 12000)
    }

    return () => {
      socket.off('invoice:paid', onInvoicePaid)
      if (timer !== null) window.clearInterval(timer)
    }
  }, [paidSuccess, invoice._id, expectedAmount, isBalancePayment, tab, intent, onPaid])

  const staticBank = useMemo(
    () =>
      config?.staticBank ?? {
        bankName: '',
        accountNo: '',
        accountName: '',
      },
    [config]
  )

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)
    const numericAmount = Number(amount)
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setFormError('Vui lòng nhập số tiền thanh toán hợp lệ.')
      return
    }
    const parsedPaidAt = paidAt ? new Date(paidAt) : null
    if (!parsedPaidAt || Number.isNaN(parsedPaidAt.getTime())) {
      setFormError('Vui lòng chọn thời gian thanh toán hợp lệ.')
      return
    }
    const trimmedRef = transactionRef.trim()
    const trimmedNote = transferNote.trim()
    const trimmedSender = senderName.trim()
    const trimmedProof = proofUrl.trim()

    if (
      paymentMethod === 'BANK_TRANSFER' &&
      !trimmedRef &&
      !trimmedNote &&
      !trimmedSender &&
      !trimmedProof
    ) {
      setFormError(
        'Vui lòng nhập ít nhất một thông tin đối soát (mã giao dịch, nội dung chuyển khoản, tên người chuyển hoặc link biên lai).'
      )
      return
    }

    setSubmitting(true)
    try {
      const created = await portalTicketService.createTicket({
        type: 'INVOICE_PAYMENT',
        title: isBalancePayment
          ? `Xác nhận thanh toán chênh lệch hóa đơn ${invoice.invoiceNumber}`
          : `Xác nhận thanh toán hóa đơn ${invoice.invoiceNumber}`,
        description: description.trim(),
        payload: {
          invoiceId: invoice._id,
          paymentMethod,
          amount: Math.round(numericAmount),
          paidAt: parsedPaidAt.toISOString(),
          bankName: bankName.trim(),
          senderName: trimmedSender,
          senderAccountLast4: senderAccountLast4.trim(),
          transactionRef: trimmedRef,
          transferNote: trimmedNote,
          proofUrl: trimmedProof,
        },
      })
      toast.success('Đã gửi yêu cầu xác nhận thanh toán')
      onTicketCreated(created)
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Không thể gửi yêu cầu thanh toán'))
    } finally {
      setSubmitting(false)
    }
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Thanh toán hóa đơn ${invoice.invoiceNumber}`}
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-canvas/80 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose()
      }}
    >
      <div className="surface my-6 w-full max-w-2xl space-y-4 p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
          <div>
            <h2 className="text-lg font-semibold text-fg">
              Thanh toán hóa đơn {invoice.invoiceNumber}
            </h2>
            <p className="mt-0.5 text-xs text-fg-muted">
              Dự án: {invoice.projectName} ·{' '}
              {isBalancePayment ? 'Khoản chênh lệch cần thu' : 'Tổng cần thanh toán'}:{' '}
              <strong className="text-primary tabular-nums">{formatVND(expectedAmount)}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-lg p-1.5 text-fg-muted transition-colors hover:bg-hover hover:text-fg"
            aria-label="Đóng"
          >
            <X className="size-4" />
          </button>
        </div>

        {paidSuccess ? (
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
                    <div className="flex flex-col items-center gap-2.5 rounded-xl border border-line bg-white p-3.5 text-center">
                      <img
                        src={qrDataUrl}
                        alt={`Mã VietQR thanh toán ${invoice.invoiceNumber}`}
                        className="size-52 object-contain"
                      />
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-[11px] font-medium text-primary">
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
                {config && !config.autoQrEnabled && config.disabledReason && (
                  <div className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-xs text-warning">
                    <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span>{config.disabledReason}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-[220px_1fr] sm:items-start">
                  <div className="flex flex-col items-center justify-center rounded-xl border border-line bg-white p-3 text-center">
                    {STATIC_QR_SRC ? (
                      <img
                        src={STATIC_QR_SRC}
                        alt="Mã QR chuyển khoản tĩnh"
                        className="size-48 object-contain"
                      />
                    ) : (
                      <div className="flex size-48 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-gray-300 bg-gray-50 p-4 text-xs text-gray-500">
                        <QrCode className="size-8 text-gray-400" aria-hidden />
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
                    />
                    <CopyRow
                      label="Số tài khoản"
                      value={staticBank.accountNo || 'Chưa cấu hình'}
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
                      className="btn btn-primary"
                    >
                      Tôi đã chuyển khoản → Gửi xác nhận
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => void handleSubmitTicket(e)}
                    className="space-y-3 border-t border-line pt-4"
                  >
                    <h3 className="text-sm font-semibold text-fg">
                      Gửi yêu cầu đối soát thanh toán (tạo ticket)
                    </h3>

                    {formError && (
                      <div role="alert" className="alert-error py-2 text-xs">
                        {formError}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="grid gap-1 text-xs font-medium text-fg-soft">
                        Hình thức thanh toán
                        <select
                          value={paymentMethod}
                          onChange={(e) =>
                            setPaymentMethod(e.target.value as InvoicePaymentMethod)
                          }
                          className="field h-10"
                        >
                          <option value="BANK_TRANSFER">Chuyển khoản ngân hàng</option>
                          <option value="CASH">Tiền mặt</option>
                          <option value="OTHER">Hình thức khác</option>
                        </select>
                      </label>
                      <label className="grid gap-1 text-xs font-medium text-fg-soft">
                        Số tiền đã chuyển (VNĐ)
                        <input
                          type="number"
                          min={1}
                          step={1}
                          value={amount}
                          onChange={(e) => setAmount(e.target.value)}
                          className="field h-10 tabular-nums"
                          required
                        />
                      </label>
                      <label className="grid gap-1 text-xs font-medium text-fg-soft">
                        Thời gian chuyển
                        <input
                          type="datetime-local"
                          value={paidAt}
                          onChange={(e) => setPaidAt(e.target.value)}
                          className="field h-10"
                          required
                        />
                      </label>
                      <label className="grid gap-1 text-xs font-medium text-fg-soft">
                        Ngân hàng nhận / gửi
                        <input
                          value={bankName}
                          onChange={(e) => setBankName(e.target.value)}
                          placeholder="VD: Vietcombank"
                          maxLength={120}
                          className="field h-10"
                        />
                      </label>
                      <label className="grid gap-1 text-xs font-medium text-fg-soft">
                        Tên người chuyển
                        <input
                          value={senderName}
                          onChange={(e) => setSenderName(e.target.value)}
                          maxLength={120}
                          className="field h-10"
                        />
                      </label>
                      <label className="grid gap-1 text-xs font-medium text-fg-soft">
                        4 số cuối TK chuyển
                        <input
                          value={senderAccountLast4}
                          onChange={(e) => setSenderAccountLast4(e.target.value)}
                          maxLength={30}
                          className="field h-10"
                        />
                      </label>
                      <label className="grid gap-1 text-xs font-medium text-fg-soft sm:col-span-2">
                        Mã giao dịch / tham chiếu
                        <input
                          value={transactionRef}
                          onChange={(e) => setTransactionRef(e.target.value)}
                          maxLength={100}
                          className="field h-10 font-mono"
                        />
                      </label>
                      <label className="grid gap-1 text-xs font-medium text-fg-soft sm:col-span-2">
                        Nội dung chuyển khoản
                        <input
                          value={transferNote}
                          onChange={(e) => setTransferNote(e.target.value)}
                          maxLength={300}
                          className="field h-10"
                        />
                      </label>
                      <label className="grid gap-1 text-xs font-medium text-fg-soft sm:col-span-2">
                        Link ảnh biên lai (không bắt buộc)
                        <input
                          type="url"
                          value={proofUrl}
                          onChange={(e) => setProofUrl(e.target.value)}
                          placeholder="https://drive.google.com/..."
                          maxLength={500}
                          className="field h-10"
                        />
                      </label>
                      <label className="grid gap-1 text-xs font-medium text-fg-soft sm:col-span-2">
                        Ghi chú thêm
                        <textarea
                          rows={2}
                          value={description}
                          onChange={(e) => setDescription(e.target.value)}
                          maxLength={2000}
                          className="field"
                        />
                      </label>
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setShowTicketForm(false)}
                        disabled={submitting}
                        className="btn btn-ghost"
                      >
                        Ẩn form
                      </button>
                      <button type="submit" disabled={submitting} className="btn btn-primary">
                        {submitting ? 'Đang gửi...' : 'Gửi yêu cầu xác nhận'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>,
    document.body
  )
}
