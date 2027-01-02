import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { isTopDialog, useDialogFocus } from '../../hooks/useDialogFocus'
import type { Invoice } from '../../types/invoice'
import { InvoicePaper } from './InvoicePaper'
import { InvoiceAdjustments } from './InvoiceAdjustments'

interface Props {
  invoice: Invoice
  updatingPayment: boolean
  canUpdatePayment: boolean
  onClose: () => void
  onPaymentStatusChange: (paymentStatus: Invoice['paymentStatus']) => Promise<void> | void
}

export function InvoiceDetailModal({
  invoice,
  updatingPayment,
  canUpdatePayment,
  onClose,
  onPaymentStatusChange,
}: Props) {
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef, true, { lockScroll: true })
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !updatingPayment &&
        !event.defaultPrevented &&
        isTopDialog(dialogRef)
      ) {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose, updatingPayment])

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Hóa đơn ${invoice.invoiceNumber}`}
      className="modal-backdrop fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-overlay/65 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !updatingPayment) onClose()
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="modal-panel my-4 w-full max-w-3xl"
      >
        <InvoicePaper
          invoice={invoice}
          updatingPayment={updatingPayment}
          canUpdatePayment={canUpdatePayment}
          onClose={onClose}
          onPaymentStatusChange={onPaymentStatusChange}
        />
        <InvoiceAdjustments invoiceId={invoice._id} canUpdatePayment={canUpdatePayment} />
      </div>
    </div>,
    document.body
  )
}