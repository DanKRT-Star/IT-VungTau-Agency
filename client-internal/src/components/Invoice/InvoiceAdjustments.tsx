import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { invoiceService } from '../../services/invoiceService'
import { useAuthStore } from '../../stores/useAuthStore'
import { useInvoiceStore } from '../../stores/useInvoiceStore'
import type { InvoiceLedger } from '../../types/invoice'
import { getApiErrorMessage } from '../../utils/apiError'

const money = (value: number) => `${value.toLocaleString('vi-VN')} ₫`
const signed = (value: number) => `${value > 0 ? '+' : ''}${money(value)}`

export function InvoiceAdjustments({
  invoiceId,
  canUpdatePayment,
}: {
  invoiceId: string
  canUpdatePayment: boolean
}) {
  const [ledger, setLedger] = useState<InvoiceLedger | null>(null)
  const [busy, setBusy] = useState(false)
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin')

  // Tăng sau mỗi lần thu / hoàn để tải lại
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let ignore = false
    invoiceService
      .fetchLedger(invoiceId)
      .then((data) => {
        if (!ignore) setLedger(data)
      })
      .catch((error: unknown) => {
        if (!ignore) toast.error(getApiErrorMessage(error, 'Không tải được phiếu điều chỉnh'))
      })
    return () => {
      ignore = true
    }
  }, [invoiceId, version])

  const [errorVersion, setErrorVersion] = useState(0)
  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    try {
      await action()
      // Cập nhật lại nhãn công nợ trên danh sách và tải lại sổ điều chỉnh trước khi mở khóa nút
      const { lastPageParams, fetchInvoices } = useInvoiceStore.getState()
      const tasks: Promise<unknown>[] = [
        invoiceService.fetchLedger(invoiceId).then((data) => setLedger(data)),
      ]
      if (lastPageParams) tasks.push(fetchInvoices(lastPageParams))
      await Promise.allSettled(tasks)
      setVersion((value) => value + 1)
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Không cập nhật được thanh toán'))
      setErrorVersion((value) => value + 1)
    } finally {
      setBusy(false)
    }
  }
  void errorVersion

  if (!ledger || ledger.adjustments.length === 0) return null
  const { adjustments, settlements, balance } = ledger

  const settle = () => {
    const question =
      balance > 0 ? `Xác nhận đã thu thêm ${money(balance)}?` : `Xác nhận đã hoàn ${money(-balance)} cho khách?`
    if (window.confirm(question)) void run(() => invoiceService.createSettlement(invoiceId, balance))
  }

  const reverse = () => {
    const reason = window.prompt('Lý do hủy lần thu / hoàn gần nhất:')?.trim()
    if (reason) void run(() => invoiceService.reverseSettlement(invoiceId, reason))
  }

  return (
    <section className="mt-3 rounded-xl border border-fg-soft/30 bg-canvas p-4 text-sm text-fg-soft">
      <h3 className="mb-2 font-semibold">Phiếu điều chỉnh</h3>
      <ul className="space-y-2">
        {adjustments.map((item) => (
          <li key={item._id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="break-all">
              {item.adjustmentNumber}
              {item.reason ? ` (${item.reason})` : ''}
            </span>
            <strong>{signed(item.delta.total)}</strong>
          </li>
        ))}
        {settlements.map((item) => (
          <li key={item._id} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {item.reversalOf ? 'Hủy ghi nhận' : item.amount > 0 ? 'Đã thu thêm' : 'Đã hoàn khách'}
              {item.createdBy?.displayName ? ` bởi ${item.createdBy.displayName}` : ''}
              {item.note ? ` (${item.note})` : ''}
            </span>
            <span>{money(Math.abs(item.amount))}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-fg-soft/30 pt-2">
        <strong>
          {balance === 0
            ? 'Không còn công nợ chênh lệch'
            : balance > 0
              ? `Còn phải thu: ${money(balance)}`
              : `Phải hoàn khách: ${money(-balance)}`}
        </strong>
        <span className="flex gap-3 text-xs">
          {((balance > 0 && canUpdatePayment) || (balance < 0 && isAdmin)) && (
            <button type="button" className="underline" disabled={busy} onClick={settle}>
              {balance > 0 ? 'Đã thu' : 'Đã hoàn'}
            </button>
          )}
          {isAdmin && settlements.length > 0 && (
            <button type="button" className="underline" disabled={busy} onClick={reverse}>
              Hủy lần gần nhất
            </button>
          )}
        </span>
      </div>
    </section>
  )
}
