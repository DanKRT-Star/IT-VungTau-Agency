import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { invoiceService } from '../../services/invoiceService'
import type { InvoiceAdjustment } from '../../types/invoice'
import { getApiErrorMessage } from '../../utils/apiError'

const money = (value: number) => `${value > 0 ? '+' : ''}${value.toLocaleString('vi-VN')} ₫`

export function InvoiceAdjustments({
  invoiceId,
  canUpdatePayment,
}: {
  invoiceId: string
  canUpdatePayment: boolean
}) {
  const [items, setItems] = useState<InvoiceAdjustment[]>([])
  const [busy, setBusy] = useState(false)

  // Tăng sau mỗi lần cập nhật thanh toán để tải lại danh sách
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let ignore = false
    invoiceService
      .fetchAdjustments(invoiceId)
      .then((data) => {
        if (!ignore) setItems(data)
      })
      .catch((error: unknown) => {
        if (!ignore) toast.error(getApiErrorMessage(error, 'Không tải được phiếu điều chỉnh'))
      })
    return () => {
      ignore = true
    }
  }, [invoiceId, version])

  const toggle = async (item: InvoiceAdjustment) => {
    const next = item.paymentStatus === 'PAID' ? 'UNPAID' : 'PAID'
    let reason: string | undefined
    if (next === 'UNPAID') {
      reason = window.prompt('Lý do bỏ xác nhận thanh toán:')?.trim()
      if (!reason) return
    }
    setBusy(true)
    try {
      await invoiceService.updateAdjustmentPayment(item._id, next, reason)
      setVersion((value) => value + 1)
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Không cập nhật được thanh toán'))
    }
    setBusy(false)
  }

  if (items.length === 0) return null

  return (
    <section className="mt-3 rounded-xl border border-fg-soft/30 bg-canvas p-4 text-sm text-fg-soft">
      <h3 className="mb-2 font-semibold">Phiếu điều chỉnh</h3>
      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item._id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="break-all">
              {item.adjustmentNumber}
              {item.reason ? ` (${item.reason})` : ''}: <strong>{money(item.delta.total)}</strong>
            </span>
            {item.delta.total > 0 && (
              <span className="flex items-center gap-2 text-xs text-fg-soft">
                {item.paymentStatus === 'PAID' ? 'Đã thu' : 'Chưa thu'}
                {canUpdatePayment && (
                  <button type="button" className="underline" disabled={busy} onClick={() => void toggle(item)}>
                    {item.paymentStatus === 'PAID' ? 'Bỏ xác nhận' : 'Xác nhận đã thu'}
                  </button>
                )}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}