import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { InvoiceDetailModal } from '../components/Invoice/InvoiceDetailModal'
import { InvoiceTable } from '../components/Invoice/InvoiceTable'
import { PaymentTransactionsPanel } from '../components/Invoice/PaymentTransactionsPanel'
import { ListToolbar } from '../components/ui/ListToolbar'
import { PaginationBar } from '../components/ui/PaginationBar'
import { SegmentedTabs } from '../components/ui/SegmentedTabs'
import { usePermissions } from '../hooks/usePermissions'
import { usePagedListState } from '../hooks/usePagedListState'
import { useInvoiceStore } from '../stores/useInvoiceStore'
import { DEFAULT_PAGE_SIZE } from '../types/pagination'
import type { Invoice } from '../types/invoice'
import { Reveal } from '../components/Animation/Reveal'

export function InvoicesPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { canUpdatePayment, canViewAllProjects } = usePermissions()
  const canViewSePay = canUpdatePayment && canViewAllProjects
  const urlQuery = searchParams.get('q') ?? ''
  const activeTab: 'invoices' | 'transactions' =
    canViewSePay && searchParams.get('tab') === 'transactions' ? 'transactions' : 'invoices'

  const setTab = (next: 'invoices' | 'transactions') => {
    const params = new URLSearchParams(searchParams)
    if (next === 'transactions') {
      params.set('tab', 'transactions')
      params.delete('q')
    } else {
      params.delete('tab')
    }
    setSearchParams(params, { replace: true })
  }

  const openInvoiceByNumber = (invoiceNumber: string) => {
    const params = new URLSearchParams()
    params.set('q', invoiceNumber)
    setSearchParams(params)
  }

  return (
    <div className="space-y-5">
      {canViewSePay && (
        <SegmentedTabs
          value={activeTab}
          onChange={setTab}
          ariaLabel="Chế độ xem hóa đơn"
          options={[
            { value: 'invoices', label: 'Danh sách hóa đơn' },
            { value: 'transactions', label: 'Giao dịch SePay & QR' },
          ]}
        />
      )}

      {activeTab === 'transactions' ? (
        <PaymentTransactionsPanel onOpenInvoice={openInvoiceByNumber} />
      ) : (
        <InvoicesPageContent key={urlQuery} initialQuery={urlQuery} />
      )}
    </div>
  )
}

function InvoicesPageContent({ initialQuery }: { initialQuery: string }) {
  const { canUpdatePayment } = usePermissions()
  const {
    invoices,
    pagination,
    loading,
    updatingPayment,
    error,
    fetchInvoices,
    updatePaymentStatus: updateInvoicePaymentStatus,
    clearError,
  } = useInvoiceStore()
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null)
  const { page, setPage, query, setQuery, debouncedQuery, submitSearch } = usePagedListState(
    300,
    initialQuery
  )
  const [statusFilter, setStatusFilter] = useState('')

  useEffect(() => {
    void fetchInvoices({
      page,
      pageSize: DEFAULT_PAGE_SIZE,
      ...(debouncedQuery ? { q: debouncedQuery } : {}),
      ...(statusFilter ? { paymentStatus: statusFilter } : {}),
    })
  }, [page, debouncedQuery, statusFilter, fetchInvoices])

  const updatePaymentStatus = async (paymentStatus: Invoice['paymentStatus']) => {
    if (!selectedInvoice) return
    clearError()
    let reason: string | undefined
    if (paymentStatus === 'UNPAID') {
      reason = window.prompt('Lý do bỏ xác nhận thanh toán:')?.trim()
      if (!reason) return
    }
    const updated = await updateInvoicePaymentStatus(selectedInvoice._id, paymentStatus, reason)
    if (updated) setSelectedInvoice(updated)
  }

  const hasFilter = Boolean(debouncedQuery || statusFilter)

  return (
    <div className="space-y-5">
      <Reveal delay={40}>
        <ListToolbar
          query={query}
          onQueryChange={setQuery}
          onSubmit={submitSearch}
          placeholder="Tìm mã hóa đơn, khách hàng, dự án..."
        >
          <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
            Trạng thái thanh toán
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value)
                setPage(1)
              }}
              className="field h-10 min-w-44"
            >
              <option value="">Tất cả</option>
              <option value="UNPAID">Chưa thanh toán</option>
              <option value="PAID">Đã thanh toán</option>
              <option value="VOID">Đã hủy</option>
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
        <div className="space-y-4">
          <InvoiceTable
            invoices={invoices}
            hasAnyInvoices={hasFilter || pagination.total > 0}
            loading={loading}
            selectedInvoiceId={selectedInvoice?._id}
            onSelectInvoice={(invoice) => {
              clearError()
              setSelectedInvoice(invoice)
            }}
          />
          <PaginationBar
            pagination={pagination}
            loading={loading}
            itemLabel="hóa đơn"
            onPageChange={setPage}
          />
        </div>
      </Reveal>
      {selectedInvoice && (
        <InvoiceDetailModal
          invoice={selectedInvoice}
          updatingPayment={updatingPayment}
          canUpdatePayment={canUpdatePayment}
          onClose={() => setSelectedInvoice(null)}
          onPaymentStatusChange={updatePaymentStatus}
        />
      )}
    </div>
  )
}