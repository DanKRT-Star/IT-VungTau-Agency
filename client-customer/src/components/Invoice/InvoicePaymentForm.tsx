import { useState } from 'react'
import type { InvoicePaymentMethod } from '../../types/ticket'
import { toLocalDateTimeInput } from '../../utils/format'
import { isSafeHttpUrl } from '../../utils/url'

const MAX_PAYMENT_AMOUNT = 100_000_000_000
const MIN_PAID_YEAR = 2000

export interface InvoicePaymentFormValues {
  paymentMethod: InvoicePaymentMethod
  amount: number
  paidAt: string
  bankName: string
  senderName: string
  senderAccountLast4: string
  transactionRef: string
  transferNote: string
  proofUrl: string
  description: string
}

interface InvoicePaymentFormProps {
  invoiceNumber: string
  defaultAmount: number
  defaultPaidAt?: string
  defaultBankName?: string
  defaultSenderName?: string
  defaultSenderAccountLast4?: string
  defaultTransactionRef?: string
  defaultTransferNote?: string
  defaultProofUrl?: string
  defaultDescription?: string
  defaultPaymentMethod?: InvoicePaymentMethod
  submitting: boolean
  submitLabel: string
  cancelLabel?: string
  heading?: string
  onCancel: () => void
  onSubmit: (values: InvoicePaymentFormValues) => Promise<string | null>
}

export function InvoicePaymentForm({
  invoiceNumber,
  defaultAmount,
  defaultPaidAt,
  defaultBankName = '',
  defaultSenderName = '',
  defaultSenderAccountLast4 = '',
  defaultTransactionRef = '',
  defaultTransferNote = '',
  defaultProofUrl = '',
  defaultDescription = '',
  defaultPaymentMethod = 'BANK_TRANSFER',
  submitting,
  submitLabel,
  cancelLabel = 'Hủy',
  heading,
  onCancel,
  onSubmit,
}: InvoicePaymentFormProps) {
  const [paymentMethod, setPaymentMethod] = useState<InvoicePaymentMethod>(defaultPaymentMethod)
  const [amount, setAmount] = useState<string>(defaultAmount > 0 ? String(defaultAmount) : '')
  const [paidAt, setPaidAt] = useState<string>(() => toLocalDateTimeInput(defaultPaidAt))
  const [bankName, setBankName] = useState(defaultBankName)
  const [senderName, setSenderName] = useState(defaultSenderName)
  const [senderAccountLast4, setSenderAccountLast4] = useState(defaultSenderAccountLast4)
  const [transactionRef, setTransactionRef] = useState(defaultTransactionRef)
  const [transferNote, setTransferNote] = useState(defaultTransferNote)
  const [proofUrl, setProofUrl] = useState(defaultProofUrl)
  const [description, setDescription] = useState(defaultDescription)
  const [formError, setFormError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)

    const numericAmount = Number(amount)
    if (
      !Number.isFinite(numericAmount) ||
      numericAmount <= 0 ||
      numericAmount > MAX_PAYMENT_AMOUNT
    ) {
      setFormError('Vui lòng nhập số tiền thanh toán hợp lệ (tối đa 100 tỷ đồng).')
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
    if (
      parsedPaidAt.getFullYear() < MIN_PAID_YEAR ||
      parsedPaidAt.getTime() > Date.now() + 24 * 60 * 60 * 1000
    ) {
      setFormError('Thời gian thanh toán nằm ngoài khoảng hợp lệ.')
      return
    }

    const trimmedRef = transactionRef.trim()
    const trimmedNote = transferNote.trim()
    const trimmedSender = senderName.trim()
    const trimmedProof = proofUrl.trim()

    if (trimmedProof && !isSafeHttpUrl(trimmedProof)) {
      setFormError('Link ảnh biên lai phải bắt đầu bằng http:// hoặc https://')
      return
    }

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

    const errorMessage = await onSubmit({
      paymentMethod,
      amount: Math.round(numericAmount),
      paidAt: parsedPaidAt.toISOString(),
      bankName: bankName.trim(),
      senderName: trimmedSender,
      senderAccountLast4: senderAccountLast4.trim(),
      transactionRef: trimmedRef,
      transferNote: trimmedNote,
      proofUrl: trimmedProof,
      description: description.trim(),
    })
    if (errorMessage) setFormError(errorMessage)
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      {heading && <h3 className="text-sm font-semibold text-fg">{heading}</h3>}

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
            max={MAX_PAYMENT_AMOUNT}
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

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <button type="button" onClick={onCancel} disabled={submitting} className="btn btn-ghost">
          {cancelLabel}
        </button>
        <button type="submit" disabled={submitting} className="btn btn-primary">
          {submitting ? 'Đang gửi...' : submitLabel}
        </button>
      </div>
    </form>
  )
}
