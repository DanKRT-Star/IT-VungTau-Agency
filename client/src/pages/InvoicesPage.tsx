import { useEffect, useMemo, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { InvoiceDetailModal } from '../components/Invoice/InvoiceDetailModal'
import { InvoiceTable } from '../components/Invoice/InvoiceTable'
import { ListToolbar } from '../components/ui/ListToolbar'
import { invoiceFilterSchema } from '../schemas/forms'
import { useAuthStore } from '../stores/useAuthStore'
import { useInvoiceStore } from '../stores/useInvoiceStore'
import type { Invoice } from '../types/invoice'
import { matchesSearch } from '../utils/search'
import { Reveal } from '../components/Animation/Reveal'


type InvoiceFilterValues = z.infer<typeof invoiceFilterSchema>

export function InvoicesPage() {
  const role = useAuthStore((state) => state.user?.role)
  const {
    invoices,
    loading,
    updatingPayment,
    error,
    fetchInvoices,
    updatePaymentStatus: updateInvoicePaymentStatus,
    clearError,
  } = useInvoiceStore()
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null)
  const [query, setQuery] = useState('')
  const { register, control } = useForm<InvoiceFilterValues>({
    resolver: zodResolver(invoiceFilterSchema),
    defaultValues: { statusFilter: '' },
  })
  const statusFilter = useWatch({ control, name: 'statusFilter' })

  useEffect(() => {
    void fetchInvoices()
  }, [fetchInvoices])

  const visibleInvoices = useMemo(
    () =>
      invoices.filter(
        (invoice) =>
          (!statusFilter || invoice.paymentStatus === statusFilter) &&
          matchesSearch(query, invoice.invoiceNumber, invoice.customerName, invoice.projectName)
      ),
    [invoices, query, statusFilter]
  )

  const updatePaymentStatus = async (paymentStatus: Invoice['paymentStatus']) => {
    if (!selectedInvoice) return
    clearError()
    const updated = await updateInvoicePaymentStatus(selectedInvoice._id, paymentStatus)
    if (updated) setSelectedInvoice(updated)
  }

  return (
    <div className="space-y-5">
      <Reveal delay={40}>
        <ListToolbar
          query={query}
          onQueryChange={setQuery}
          placeholder="Tìm mã hóa đơn, khách hàng, dự án..."
        >
          <label className="grid gap-1.5 text-xs font-medium text-mist-300">
            Trạng thái thanh toán
            <select {...register('statusFilter')} className="field h-10 min-w-44">
              <option value="">Tất cả</option>
              <option value="UNPAID">Chưa thanh toán</option>
              <option value="PAID">Đã thanh toán</option>
            </select>
          </label>
        </ListToolbar>
      </Reveal>
      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      <Reveal delay={80}>
        <InvoiceTable
          invoices={visibleInvoices}
          hasAnyInvoices={invoices.length > 0}
          loading={loading}
          selectedInvoiceId={selectedInvoice?._id}
          onSelectInvoice={(invoice) => {
            clearError()
            setSelectedInvoice(invoice)
          }}
          
        />
      </Reveal>
      {selectedInvoice && (
        <InvoiceDetailModal
          invoice={selectedInvoice}
          updatingPayment={updatingPayment}
          canUpdatePayment={role === 'admin' || role === 'pm'}
          onClose={() => setSelectedInvoice(null)}
          onPaymentStatusChange={updatePaymentStatus}
        />
      )}
    </div>
  )
}