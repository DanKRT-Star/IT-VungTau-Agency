import type { Invoice } from '../../types/invoice'
import { formatDate, formatVND } from '../../utils/format'
import Logo from '../../assets/Logo.png'

interface Props {
  invoice: Invoice
  updatingPayment: boolean
  canUpdatePayment: boolean
  onClose: () => void
  onPaymentStatusChange: (status: Invoice['paymentStatus']) => void
}

const formatTimestamp = (value: string) =>
  new Date(value).toLocaleString('vi-VN', {
    dateStyle: 'long',
    timeStyle: 'short',
  })

export function InvoicePaper({
  invoice,
  updatingPayment,
  canUpdatePayment,
  onClose,
  onPaymentStatusChange,
}: Props) {
  const isPaid = invoice.paymentStatus === 'PAID'

  return (
    <article className="invoice-print-area mx-auto w-full max-w-3xl bg-white p-6 text-slate-900 shadow-xl sm:p-10">
      <header className="flex flex-wrap items-start justify-between gap-5 border-b-2 border-slate-800 pb-6">
        <div>
          <div className="flex items-center gap-3">
            <img
              src={Logo}
              alt="Logo IT Vũng Tàu"
              className="size-16 shrink-0 rounded-full object-contain"
            />
            <div>
              <p className="text-sm font-bold uppercase tracking-[0.18em] text-slate-600">
                IT Vũng Tàu Agency
              </p>
              <h2 className="mt-1 font-heading text-3xl font-semibold uppercase tracking-wide">
                Hóa đơn
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {invoice.sourceType === 'RENEWAL' ? 'Hóa đơn gia hạn dịch vụ' : 'Hóa đơn dịch vụ'}
              </p>
            </div>
          </div>
        </div>
        <div className="text-right text-sm">
          <p className="font-semibold">{invoice.invoiceNumber}</p>
          <p className="mt-1 text-slate-600">{formatTimestamp(invoice.issuedAt)}</p>
          <p
            className={`mt-3 inline-flex rounded-full border px-3 py-1 text-xs font-bold ${
              isPaid
                ? 'border-emerald-700 text-emerald-800'
                : 'border-amber-700 text-amber-800'
            }`}
          >
            {isPaid ? 'ĐÃ THANH TOÁN' : 'CHƯA THANH TOÁN'}
          </p>
        </div>
      </header>

      <section className="grid gap-5 border-b border-slate-300 py-6 text-sm sm:grid-cols-2">
        <div>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
            Khách hàng
          </h3>
          <p className="font-semibold">{invoice.customerName}</p>
          {invoice.customerAddress && <p className="mt-1">{invoice.customerAddress}</p>}
          {invoice.customerPhone && <p className="mt-1">{invoice.customerPhone}</p>}
          {invoice.customerEmail && <p className="mt-1">{invoice.customerEmail}</p>}
        </div>
        <div>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
            Dự án
          </h3>
          <p className="font-semibold">{invoice.projectName}</p>
          <p className="mt-1 text-slate-600">
            {invoice.sourceType === 'RENEWAL' ? 'Gia hạn' : 'Đăng ký mới'}
          </p>
        </div>
      </section>

      <div className="w-full overflow-x-auto">
        <table className="w-full min-w-125 border-collapse text-left text-sm">
          <thead>
            <tr className="border-b-2 border-slate-700 text-xs uppercase text-slate-600">
              <th className="py-3 pr-3">Mô tả</th>
              <th className="px-2 py-3 text-center">Số kỳ gia hạn</th>
              <th className="px-2 py-3 text-right">Đơn giá</th>
              <th className="px-2 py-3 text-center">VAT</th>
              <th className="py-3 pl-2 text-right">Thành tiền</th>
            </tr>
          </thead>
          <tbody>
            {invoice.items.map((item, index) => (
              <tr key={`${item.description}-${index}`} className="border-b border-slate-200">
                <td className="py-4 pr-3">
                  <p className="font-medium">{item.description}</p>
                  {(item.periodStart || item.periodEnd) && (
                    <p className="mt-1 text-xs text-slate-500">
                      {formatDate(item.periodStart)} – {formatDate(item.periodEnd)}
                    </p>
                  )}
                  {item.discountAmount > 0 && (
                    <p className="mt-1 text-xs text-slate-500">
                      Giảm giá: −{formatVND(item.discountAmount)}
                    </p>
                  )}
                </td>
                <td className="px-2 py-4 text-center">
                  {item.quantity} {item.unit}
                </td>
                <td className="px-2 py-4 text-right tabular-nums">
                  {formatVND(item.unitPrice)}
                </td>
                <td className="px-2 py-4 text-center">{item.vatRate}%</td>
                <td className="py-4 pl-2 text-right font-medium tabular-nums">
                  {formatVND(item.total)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="ml-auto mt-6 w-full max-w-sm space-y-2 border-t border-slate-300 pt-4 text-sm">
        <div className="flex justify-between gap-4">
          <span>Tạm tính</span>
          <span className="tabular-nums">{formatVND(invoice.subtotal)}</span>
        </div>
        {invoice.discountAmount > 0 && (
          <div className="flex justify-between gap-4">
            <span>Giảm giá</span>
            <span className="tabular-nums">−{formatVND(invoice.discountAmount)}</span>
          </div>
        )}
        <div className="flex justify-between gap-4">
          <span>Tổng VAT</span>
          <span className="tabular-nums">{formatVND(invoice.vatAmount)}</span>
        </div>
        <div className="flex justify-between gap-4 border-t border-slate-400 pt-3 text-base font-bold">
          <span>Tổng thanh toán</span>
          <span className="tabular-nums">{formatVND(invoice.total)}</span>
        </div>
      </section>

      <footer className="mt-10 border-t border-slate-200 pt-5 text-center text-xs text-slate-500">
        Cảm ơn Quý khách đã sử dụng dịch vụ của IT Vũng Tàu Agency.
      </footer>

      <div className="mt-7 flex flex-wrap justify-end gap-2 print:hidden">
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center justify-center rounded-lg border border-slate-800 bg-slate-800 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-800"
        >
          Xuất file PDF
        </button>
        {canUpdatePayment && (
          <button
            type="button"
            disabled={updatingPayment}
            onClick={() => onPaymentStatusChange(isPaid ? 'UNPAID' : 'PAID')}
            className={`inline-flex items-center justify-center rounded-lg border px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${
              isPaid
                ? 'border-amber-300 bg-amber-100 text-amber-900 hover:bg-amber-200 focus-visible:outline-amber-700'
                : 'border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800 focus-visible:outline-emerald-700'
            }`}
          >
            {updatingPayment
              ? 'Đang cập nhật...'
              : isPaid
                ? 'Đánh dấu chưa thanh toán'
                : 'Đánh dấu đã thanh toán'}
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          disabled={updatingPayment}
          className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Đóng
        </button>
      </div>
    </article>
  )
}
