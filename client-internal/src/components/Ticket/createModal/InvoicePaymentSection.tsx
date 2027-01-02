import { Info } from 'lucide-react'
import type { EligibleInvoiceForTicket, InvoicePaymentMethod } from '../../../types/ticket'
import { formatDate, formatVND } from '../../../utils/format'

interface Props {
  customerId: string
  invoicesLoading: boolean
  invoicesError: string | null
  eligibleInvoices: EligibleInvoiceForTicket[]
  selectedInvoiceId: string
  selectedInvoice: EligibleInvoiceForTicket | null
  paymentMethod: InvoicePaymentMethod
  paymentAmount: string
  paymentPaidAt: string
  bankName: string
  senderName: string
  senderAccountLast4: string
  transactionRef: string
  transferNote: string
  proofUrl: string
  onSelectInvoice: (inv: EligibleInvoiceForTicket) => void
  onPaymentMethodChange: (value: InvoicePaymentMethod) => void
  onPaymentAmountChange: (value: string) => void
  onPaymentPaidAtChange: (value: string) => void
  onBankNameChange: (value: string) => void
  onSenderNameChange: (value: string) => void
  onSenderAccountLast4Change: (value: string) => void
  onTransactionRefChange: (value: string) => void
  onTransferNoteChange: (value: string) => void
  onProofUrlChange: (value: string) => void
}

export function InvoicePaymentSection({
  customerId,
  invoicesLoading,
  invoicesError,
  eligibleInvoices,
  selectedInvoiceId,
  selectedInvoice,
  paymentMethod,
  paymentAmount,
  paymentPaidAt,
  bankName,
  senderName,
  senderAccountLast4,
  transactionRef,
  transferNote,
  proofUrl,
  onSelectInvoice,
  onPaymentMethodChange,
  onPaymentAmountChange,
  onPaymentPaidAtChange,
  onBankNameChange,
  onSenderNameChange,
  onSenderAccountLast4Change,
  onTransactionRefChange,
  onTransferNoteChange,
  onProofUrlChange,
}: Props) {
  return (
    <div className="space-y-4 rounded-xl border border-line bg-subtle/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold tracking-wider text-fg-soft uppercase">
          Hóa đơn &amp; thông tin thanh toán
        </h3>
        <span className="text-[11px] text-fg-muted">
          Duyệt xong sẽ tự đánh dấu đã thanh toán
        </span>
      </div>

      {!customerId ? (
        <p className="text-xs text-fg-muted">
          Vui lòng chọn khách hàng trước để tải danh sách hóa đơn cần thanh toán.
        </p>
      ) : invoicesLoading ? (
        <p className="text-xs text-fg-muted">Đang tải danh sách hóa đơn...</p>
      ) : invoicesError ? (
        <div role="alert" className="alert-error py-2 text-xs">
          {invoicesError}
        </div>
      ) : eligibleInvoices.length === 0 ? (
        <p className="text-xs text-fg-muted">
          Khách hàng này không còn hóa đơn chưa thanh toán hoặc khoản chênh lệch phải thu.
        </p>
      ) : (
        <div className="space-y-2">
          <p className="text-xs font-medium text-fg-soft">Chọn hóa đơn *</p>
          <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
            {eligibleInvoices.map((inv) => {
              const disabled = Boolean(inv.pendingPaymentTicket)
              const selected = selectedInvoiceId === inv._id
              return (
                <button
                  key={inv._id}
                  type="button"
                  disabled={disabled}
                  aria-pressed={selected}
                  onClick={() => onSelectInvoice(inv)}
                  className={`flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left text-xs transition-colors ${
                    disabled
                      ? 'cursor-not-allowed border-line bg-subtle/60 opacity-65'
                      : selected
                        ? 'border-primary bg-primary/10 ring-1 ring-primary/35'
                        : 'border-line bg-surface hover:bg-hover/40'
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-fg">{inv.invoiceNumber}</span>
                      {inv.paymentKind === 'BALANCE' && (
                        <span className="rounded bg-warning/15 px-1.5 py-0.5 text-[11px] font-medium text-warning">
                          Thu chênh lệch
                        </span>
                      )}
                      {inv.paymentStatus === 'DRAFT' && (
                        <span className="rounded bg-primary/12 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                          Chờ kích hoạt dự án
                        </span>
                      )}
                      {inv.pendingPaymentTicket && (
                        <span className="rounded bg-subtle px-1.5 py-0.5 text-[11px] text-fg-muted">
                          Đang chờ ({inv.pendingPaymentTicket.ticketNumber})
                        </span>
                      )}
                    </div>
                    <div className="truncate text-fg-muted">
                      {inv.projectName} · Xuất ngày {formatDate(inv.issuedAt)}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-semibold text-fg tabular-nums">
                      {formatVND(inv.expectedAmount)}
                    </div>
                    {inv.paymentKind === 'BALANCE' && (
                      <div className="text-[11px] text-fg-muted tabular-nums">
                        Gốc: {formatVND(inv.total)}
                      </div>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {selectedInvoice && (
        <div className="space-y-3 border-t border-line pt-3">
          <div className="flex items-start gap-2 rounded-lg border border-line bg-surface/70 px-3 py-2 text-xs text-fg-soft">
            <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
            <span>
              Tạm thời hệ thống chưa hỗ trợ tải lên ảnh biên lai. Hãy điền thông tin đối soát khách
              gửi qua điện thoại / Zalo (hoặc dán link ảnh Drive nếu có).
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="ticket-pay-method">
                Hình thức thanh toán
              </label>
              <select
                id="ticket-pay-method"
                value={paymentMethod}
                onChange={(e) => onPaymentMethodChange(e.target.value as InvoicePaymentMethod)}
                className="field"
              >
                <option value="BANK_TRANSFER">Chuyển khoản ngân hàng</option>
                <option value="CASH">Tiền mặt</option>
                <option value="OTHER">Hình thức khác</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="ticket-pay-amount">
                Số tiền khách báo đã chuyển (VNĐ) *
              </label>
              <input
                id="ticket-pay-amount"
                type="number"
                min={1}
                step={1}
                value={paymentAmount}
                onChange={(e) => onPaymentAmountChange(e.target.value)}
                className="field tabular-nums"
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="ticket-pay-at">
                Thời gian thanh toán *
              </label>
              <input
                id="ticket-pay-at"
                type="datetime-local"
                value={paymentPaidAt}
                onChange={(e) => onPaymentPaidAtChange(e.target.value)}
                className="field"
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="ticket-pay-bank">
                Ngân hàng / ví thanh toán
              </label>
              <input
                id="ticket-pay-bank"
                value={bankName}
                onChange={(e) => onBankNameChange(e.target.value)}
                placeholder="VD: Vietcombank, MB Bank, MoMo..."
                maxLength={120}
                className="field"
              />
            </div>
            <div>
              <label className="label" htmlFor="ticket-pay-sender">
                Tên người chuyển / chủ TK
              </label>
              <input
                id="ticket-pay-sender"
                value={senderName}
                onChange={(e) => onSenderNameChange(e.target.value)}
                placeholder="VD: Nguyễn Văn A"
                maxLength={120}
                className="field"
              />
            </div>
            <div>
              <label className="label" htmlFor="ticket-pay-last4">
                4 số cuối / số TK rút gọn
              </label>
              <input
                id="ticket-pay-last4"
                value={senderAccountLast4}
                onChange={(e) => onSenderAccountLast4Change(e.target.value)}
                placeholder="VD: 1234"
                maxLength={30}
                className="field"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="ticket-pay-ref">
                Mã giao dịch / mã tham chiếu
              </label>
              <input
                id="ticket-pay-ref"
                value={transactionRef}
                onChange={(e) => onTransactionRefChange(e.target.value)}
                placeholder="VD: FT26363123456789"
                maxLength={100}
                className="field font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="ticket-pay-note">
                Nội dung chuyển khoản
              </label>
              <input
                id="ticket-pay-note"
                value={transferNote}
                onChange={(e) => onTransferNoteChange(e.target.value)}
                placeholder={`VD: Thanh toan ${selectedInvoice.invoiceNumber}`}
                maxLength={300}
                className="field"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="ticket-pay-proof">
                Link biên lai / ảnh (không bắt buộc)
              </label>
              <input
                id="ticket-pay-proof"
                type="url"
                value={proofUrl}
                onChange={(e) => onProofUrlChange(e.target.value)}
                placeholder="https://drive.google.com/..."
                maxLength={500}
                className="field"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
