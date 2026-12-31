import { INVOICE_STATUS_LABELS, type Invoice } from '../../types/invoice'
import { formatTimestamp } from '../../utils/format'
import { Badge } from '../ui/Badge'
import {
  DataTable,
  RowActions,
  RowButton,
  TableEmptyRow,
  TableLoadingRow,
  Td,
  Tr,
} from '../ui/DataTable'

const balanceLabel = (balance = 0) =>
  balance === 0
    ? null
    : `${balance > 0 ? 'Còn thu' : 'Cần hoàn'} ${Math.abs(balance).toLocaleString('vi-VN')} ₫`

interface Props {
  invoices: Invoice[]
  hasAnyInvoices: boolean
  loading: boolean
  selectedInvoiceId?: string
  onSelectInvoice: (invoice: Invoice) => void
}

export function InvoiceTable({
  invoices,
  hasAnyInvoices,
  loading,
  selectedInvoiceId,
  onSelectInvoice,
}: Props) {
  return (
    <>
      {/* Mobile Card View */}
      <div className="space-y-3 md:hidden">
        {loading ? (
          <div className="rounded-xl border p-4 text-sm text-fg-muted">
            Đang tải hóa đơn...
          </div>
        ) : invoices.length === 0 ? (
          <div className="rounded-xl border p-4 text-sm text-fg-muted">
            {hasAnyInvoices ? 'Không có hóa đơn phù hợp.' : 'Chưa có hóa đơn nào.'}
          </div>
        ) : (
          invoices.map((invoice) => {
            const timestamp = formatTimestamp(invoice.issuedAt)
            const isSelected = selectedInvoiceId === invoice._id
            return (
              <div
                key={invoice._id}
                className={`space-y-2.5 rounded-xl border p-3.5 ${
                  isSelected
                    ? 'border-success/40 bg-success/5'
                    : 'surface'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-fg">{invoice.customerName}</p>
                    <p className="mt-0.5 truncate text-xs text-fg-muted">{invoice.projectName}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                  <span
                    title={
                      invoice.paymentStatus === 'DRAFT'
                        ? 'Thanh toán để kích hoạt dự án'
                        : undefined
                    }
                  >
                    <Badge
                      tone={
                        invoice.paymentStatus === 'PAID'
                          ? 'success'
                          : invoice.paymentStatus === 'VOID'
                            ? 'neutral'
                            : 'warning'
                      }
                    >
                      {INVOICE_STATUS_LABELS[invoice.paymentStatus]}
                    </Badge>
                  </span>
                  {balanceLabel(invoice.balance) && (
                    <Badge tone="warning">{balanceLabel(invoice.balance)}</Badge>
                  )}
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-line pt-2.5 text-xs text-fg-muted">
                  <span className="tabular-nums">{timestamp.date}</span>
                  <RowButton kind="detail" onClick={() => onSelectInvoice(invoice)}>
                    Chi tiết
                  </RowButton>
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Desktop Table View */}
      <div className="hidden md:block">
        <DataTable
          minWidth="min-w-170"
          columns={[
            { label: 'Ngày tạo' },
            { label: 'Khách hàng' },
            { label: 'Trạng thái thanh toán' },
            { label: 'Thao tác' },
          ]}
        >
          {loading ? (
            <TableLoadingRow colSpan={4} label="Đang tải hóa đơn" />
          ) : invoices.length === 0 ? (
            <TableEmptyRow colSpan={4}>
              {hasAnyInvoices ? 'Không có hóa đơn phù hợp.' : 'Chưa có hóa đơn nào.'}
            </TableEmptyRow>
          ) : (
            invoices.map((invoice, idx) => {
              const timestamp = formatTimestamp(invoice.issuedAt)
              return (
                <Tr
                  key={invoice._id}
                  index={idx}
                  className={selectedInvoiceId === invoice._id ? 'bg-success/5' : ''}
                >
                  <Td>
                    <span className="block text-fg-soft">{timestamp.date}</span>
                    <span className="mt-1 block text-xs text-fg-muted">{timestamp.time}</span>
                  </Td>
                  <Td>
                    <span className="block font-medium text-fg">{invoice.customerName}</span>
                    <span className="mt-0.5 block text-xs text-fg-muted">{invoice.projectName}</span>
                  </Td>
                  <Td>
                    <span
                      title={
                        invoice.paymentStatus === 'DRAFT'
                          ? 'Thanh toán để kích hoạt dự án'
                          : undefined
                      }
                    >
                      <Badge
                        tone={
                          invoice.paymentStatus === 'PAID'
                            ? 'success'
                            : invoice.paymentStatus === 'VOID'
                              ? 'neutral'
                              : 'warning'
                        }
                      >
                        {INVOICE_STATUS_LABELS[invoice.paymentStatus]}
                      </Badge>
                    </span>
                    {balanceLabel(invoice.balance) && (
                      <Badge tone="warning">{balanceLabel(invoice.balance)}</Badge>
                    )}
                  </Td>
                  <Td align="right">
                    <RowActions>
                      <RowButton kind="detail" onClick={() => onSelectInvoice(invoice)}>
                        Chi tiết
                      </RowButton>
                    </RowActions>
                  </Td>
                </Tr>
              )
            })
          )}
        </DataTable>
      </div>
    </>
  )
}