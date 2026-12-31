import { Info } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { PortalModal } from '../PortalModal'
import { portalTicketService } from '../../services/portalTicketService'
import type { PortalInvoice } from '../../types/invoice'
import type { InvoicePaymentPayload, PortalTicket } from '../../types/ticket'
import { getApiErrorMessage } from '../../utils/apiError'
import { formatVND } from '../../utils/format'
import { InvoicePaymentForm, type InvoicePaymentFormValues } from './InvoicePaymentForm'

interface Props {
  invoice?: PortalInvoice
  editingTicket?: PortalTicket
  initialPayload?: InvoicePaymentPayload
  onClose: () => void
  onSaved: (ticket: PortalTicket) => void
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

  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (values: InvoicePaymentFormValues): Promise<string | null> => {
    const payloadData: Record<string, unknown> = {
      invoiceId,
      paymentMethod: values.paymentMethod,
      amount: values.amount,
      paidAt: values.paidAt,
      bankName: values.bankName,
      senderName: values.senderName,
      senderAccountLast4: values.senderAccountLast4,
      transactionRef: values.transactionRef,
      transferNote: values.transferNote,
      proofUrl: values.proofUrl,
    }

    setSubmitting(true)
    try {
      const saved =
        isEditing && editingTicket
          ? await portalTicketService.updateTicket(editingTicket._id, {
              description: values.description,
              payload: payloadData,
            })
          : await portalTicketService.createTicket({
              type: 'INVOICE_PAYMENT',
              title: isBalancePayment
                ? `Xác nhận thanh toán chênh lệch hóa đơn ${invoiceNumber}`
                : `Xác nhận thanh toán hóa đơn ${invoiceNumber}`,
              description: values.description,
              payload: payloadData,
            })
      toast.success(
        isEditing
          ? 'Đã cập nhật thông tin thanh toán'
          : 'Đã gửi yêu cầu xác nhận thanh toán'
      )
      onSaved(saved)
      return null
    } catch (err) {
      return getApiErrorMessage(err, 'Không thể gửi yêu cầu thanh toán')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <PortalModal
      title={
        isEditing ? 'Cập nhật thông tin thanh toán' : 'Gửi yêu cầu xác nhận thanh toán'
      }
      description={`Hóa đơn ${invoiceNumber}${projectName ? ` · Dự án ${projectName}` : ''}`}
      maxWidth="max-w-xl"
      busy={submitting}
      onClose={onClose}
      bodyClassName="space-y-4 p-5 sm:p-6"
    >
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

      <InvoicePaymentForm
        invoiceNumber={invoiceNumber}
        defaultAmount={Number(initialPayload?.amount ?? expectedAmount)}
        defaultPaidAt={initialPayload?.paidAt}
        defaultBankName={initialPayload?.bankName}
        defaultSenderName={initialPayload?.senderName}
        defaultSenderAccountLast4={initialPayload?.senderAccountLast4}
        defaultTransactionRef={initialPayload?.transactionRef}
        defaultTransferNote={initialPayload?.transferNote}
        defaultProofUrl={initialPayload?.proofUrl}
        defaultDescription={editingTicket?.description}
        defaultPaymentMethod={initialPayload?.paymentMethod}
        submitting={submitting}
        submitLabel={isEditing ? 'Lưu cập nhật' : 'Gửi xác nhận thanh toán'}
        onCancel={onClose}
        onSubmit={handleSubmit}
      />
    </PortalModal>
  )
}
