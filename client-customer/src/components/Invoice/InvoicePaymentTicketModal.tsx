import { Info, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import { portalTicketService } from '../../services/portalTicketService'
import type { PortalInvoice } from '../../types/invoice'
import type { InvoicePaymentMethod, InvoicePaymentPayload, PortalTicket } from '../../types/ticket'
import { getApiErrorMessage } from '../../utils/apiError'
import { formatVND } from '../../utils/format'

interface Props {
  invoice?: PortalInvoice
  editingTicket?: PortalTicket
  initialPayload?: InvoicePaymentPayload
  onClose: () => void
  onSaved: (ticket: PortalTicket) => void
}

const toLocalDateTimeInput = (iso?: string) => {
  const date = iso ? new Date(iso) : new Date()
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`
}

export function InvoicePaymentTicketModal({
  invoice,
  editingTicket,
  initialPayload,
  onClose,
  onSaved,
}: Props) {
  const isEditing = Boolean(editingTicket)
  const isBalancePayment = invoice
    ? invoice.paymentStatus === 'PAID' && invoice.balance > 0
    : initialPayload?.paymentKind === 'BALANCE'

  const invoiceId = invoice?._id || initialPayload?.invoiceId || ''
  const invoiceNumber = invoice?.invoiceNumber || initialPayload?.invoiceNumber || ''
  const projectName = invoice?.projectName || initialPayload?.projectName || ''
  const expectedAmount = invoice
    ? isBalancePayment
      ? invoice.balance
      : invoice.total
    : Number(initialPayload?.expectedAmount ?? 0)

  const [paymentMethod, setPaymentMethod] = useState<InvoicePaymentMethod>(
    initialPayload?.paymentMethod || 'BANK_TRANSFER'
  )
  const [amount, setAmount] = useState<string>(
    String(initialPayload?.amount ?? (expectedAmount > 0 ? expectedAmount : ''))
  )
  const [paidAt, setPaidAt] = useState<string>(() => toLocalDateTimeInput(initialPayload?.paidAt))
  const [bankName, setBankName] = useState(initialPayload?.bankName || '')
  const [senderName, setSenderName] = useState(initialPayload?.senderName || '')
  const [senderAccountLast4, setSenderAccountLast4] = useState(
    initialPayload?.senderAccountLast4 || ''
  )
  const [transactionRef, setTransactionRef] = useState(initialPayload?.transactionRef || '')
  const [transferNote, setTransferNote] = useState(initialPayload?.transferNote || '')
  const [proofUrl, setProofUrl] = useState(initialPayload?.proofUrl || '')
  const [description, setDescription] = useState(editingTicket?.description || '')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose, submitting])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)

    const numericAmount = Number(amount)
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setFormError('Vui lòng nhập số tiền thanh toán hợp lệ.')
      return
    }
    if (!paidAt) {
      setFormError('Vui lòng chọn thời gian thanh toán.')
      return
    }
    const parsedPaidAt = new Date(paidAt)
    if (Number.isNaN(parsedPaidAt.getTime())) {
      setFormError('Thời gian thanh toán không hợp lệ.')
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

    const payloadData: Record<string, unknown> = {
      invoiceId,
      paymentMethod,
      amount: Math.round(numericAmount),
      paidAt: parsedPaidAt.toISOString(),
      bankName: bankName.trim(),
      senderName: trimmedSender,
      senderAccountLast4: senderAccountLast4.trim(),
      transactionRef: trimmedRef,
      transferNote: trimmedNote,
      proofUrl: trimmedProof,
    }

    setSubmitting(true)
    try {
      const saved =
        isEditing && editingTicket
          ? await portalTicketService.updateTicket(editingTicket._id, {
              description: description.trim(),
              payload: payloadData,
            })
          : await portalTicketService.createTicket({
              type: 'INVOICE_PAYMENT',
              title: isBalancePayment
                ? `Xác nhận thanh toán chênh lệch hóa đơn ${invoiceNumber}`
                : `Xác nhận thanh toán hóa đơn ${invoiceNumber}`,
              description: description.trim(),
              payload: payloadData,
            })
      toast.success(
        isEditing
          ? 'Đã cập nhật thông tin thanh toán'
          : 'Đã gửi yêu cầu xác nhận thanh toán'
      )
      onSaved(saved)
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
      aria-label={
        isEditing ? 'Cập nhật thông tin thanh toán' : 'Gửi yêu cầu thanh toán hóa đơn'
      }
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-canvas/80 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose()
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="surface my-6 w-full max-w-xl space-y-4 p-5 sm:p-6"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
          <div>
            <h2 className="text-lg font-semibold text-fg">
              {isEditing
                ? 'Cập nhật thông tin thanh toán'
                : 'Gửi yêu cầu xác nhận thanh toán'}
            </h2>
            <p className="mt-0.5 text-xs text-fg-muted">
              Hóa đơn <strong className="font-mono text-fg">{invoiceNumber}</strong>
              {projectName ? ` · Dự án ${projectName}` : ''}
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

        <div className="flex items-center justify-between gap-3 rounded-xl border border-primary/25 bg-primary/8 px-4 py-3 text-sm">
          <span className="text-fg-soft">
            {isBalancePayment ? 'Số tiền chênh lệch cần thanh toán' : 'Tổng tiền hóa đơn'}
          </span>
          <strong className="text-base text-primary tabular-nums">
            {formatVND(expectedAmount)}
          </strong>
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-line bg-subtle/60 px-3.5 py-2.5 text-xs text-fg-soft">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <span>
            Tạm thời hệ thống chưa hỗ trợ tải lên ảnh biên lai. Vui lòng điền các thông tin giao
            dịch bên dưới (hoặc dán link ảnh Drive nếu có) để đội ngũ đối soát nhanh nhất.
          </span>
        </div>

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
              onChange={(e) => setPaymentMethod(e.target.value as InvoicePaymentMethod)}
              className="field h-10"
            >
              <option value="BANK_TRANSFER">Chuyển khoản ngân hàng</option>
              <option value="CASH">Tiền mặt</option>
              <option value="OTHER">Hình thức khác</option>
            </select>
          </label>

          <label className="grid gap-1 text-xs font-medium text-fg-soft">
            Số tiền đã thanh toán (VNĐ)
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
            Thời gian thanh toán
            <input
              type="datetime-local"
              value={paidAt}
              onChange={(e) => setPaidAt(e.target.value)}
              className="field h-10"
              required
            />
          </label>

          <label className="grid gap-1 text-xs font-medium text-fg-soft">
            Ngân hàng / ví thanh toán
            <input
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="VD: Vietcombank, MB Bank, MoMo..."
              maxLength={120}
              className="field h-10"
            />
          </label>

          <label className="grid gap-1 text-xs font-medium text-fg-soft">
            Tên người chuyển / chủ TK
            <input
              value={senderName}
              onChange={(e) => setSenderName(e.target.value)}
              placeholder="VD: Nguyễn Văn A"
              maxLength={120}
              className="field h-10"
            />
          </label>

          <label className="grid gap-1 text-xs font-medium text-fg-soft">
            4 số cuối / số TK rút gọn
            <input
              value={senderAccountLast4}
              onChange={(e) => setSenderAccountLast4(e.target.value)}
              placeholder="VD: 1234"
              maxLength={30}
              className="field h-10"
            />
          </label>

          <label className="grid gap-1 text-xs font-medium text-fg-soft sm:col-span-2">
            Mã giao dịch / mã tham chiếu
            <input
              value={transactionRef}
              onChange={(e) => setTransactionRef(e.target.value)}
              placeholder="VD: FT26363123456789"
              maxLength={100}
              className="field h-10 font-mono"
            />
          </label>

          <label className="grid gap-1 text-xs font-medium text-fg-soft sm:col-span-2">
            Nội dung chuyển khoản
            <input
              value={transferNote}
              onChange={(e) => setTransferNote(e.target.value)}
              placeholder={`VD: Thanh toan ${invoiceNumber}`}
              maxLength={300}
              className="field h-10"
            />
          </label>

          <label className="grid gap-1 text-xs font-medium text-fg-soft sm:col-span-2">
            Link biên lai / ảnh (không bắt buộc)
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
            Ghi chú thêm cho đội ngũ
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Thông tin thêm (nếu có)..."
              maxLength={2000}
              className="field"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
          <button type="button" onClick={onClose} disabled={submitting} className="btn btn-ghost">
            Hủy
          </button>
          <button type="submit" disabled={submitting} className="btn btn-primary">
            {submitting
              ? 'Đang gửi...'
              : isEditing
                ? 'Lưu cập nhật'
                : 'Gửi xác nhận thanh toán'}
          </button>
        </div>
      </form>
    </div>,
    document.body
  )
}
