import type { Invoice } from '../../types/invoice'
import { formatAuditTimestamp } from '../../utils/auditLog'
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
          <div className="rounded-xl border p-4 text-sm text-mist-400">
            Đang tải hóa đơn...
          </div>
        ) : invoices.length === 0 ? (
          <div className="rounded-xl border p-4 text-sm text-mist-400">
            {hasAnyInvoices ? 'Không có hóa đơn phù hợp.' : 'Chưa có hóa đơn nào.'}
          </div>
        ) : (
          invoices.map((invoice) => {
            const timestamp = formatAuditTimestamp(invoice.issuedAt)
            const isSelected = selectedInvoiceId === invoice._id
            return (
              <div
                key={invoice._id}
                className={`space-y-2.5 rounded-xl border p-3.5 ${
                  isSelected
                    ? 'border-rev/40 bg-rev/5'
                    : 'surface'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-mist-100">{invoice.customerName}</p>
                    <p className="mt-0.5 truncate text-xs text-mist-400">{invoice.projectName}</p>
                  </div>
                  <Badge tone={invoice.paymentStatus === 'PAID' ? 'success' : 'warning'}>
                    {invoice.paymentStatus === 'PAID' ? 'Đã thanh toán' : 'Chưa thanh toán'}
                  </Badge>
                </div>

                <div className="flex items-center justify-between border-t border-mist-800/60 pt-2.5 text-xs text-mist-400">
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
              const timestamp = formatAuditTimestamp(invoice.issuedAt)
              return (
                <Tr
                  key={invoice._id}
                  index={idx}
                  className={selectedInvoiceId === invoice._id ? 'bg-rev/5' : ''}
                >
                  <Td>
                    <span className="block text-mist-300">{timestamp.date}</span>
                    <span className="mt-1 block text-xs text-mist-400">{timestamp.time}</span>
                  </Td>
                  <Td>
                    <span className="block font-medium text-mist-100">{invoice.customerName}</span>
                    <span className="mt-0.5 block text-xs text-mist-400">{invoice.projectName}</span>
                  </Td>
                  <Td>
                    <Badge tone={invoice.paymentStatus === 'PAID' ? 'success' : 'warning'}>
                      {invoice.paymentStatus === 'PAID' ? 'Đã thanh toán' : 'Chưa thanh toán'}
                    </Badge>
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