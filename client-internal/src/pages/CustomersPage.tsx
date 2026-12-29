import { Plus as IconPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { usePermissions } from '../hooks/usePermissions'
import { useMobileCreateAction } from '../hooks/useMobileCreateAction'
import { usePagedListState } from '../hooks/usePagedListState'
import { useCustomerStore } from '../stores/useCustomerStore'
import { CreateCustomerModal } from '../components/Customer/CustomerCreateModal'
import { CustomerEditModal } from '../components/Customer/CustomerEditModal'
import { CustomerTable } from '../components/Customer/CustomerTable'
import { Reveal } from '../components/Animation/Reveal'
import { ListToolbar } from '../components/ui/ListToolbar'
import { PaginationBar } from '../components/ui/PaginationBar'
import { DEFAULT_PAGE_SIZE } from '../types/pagination'
import type { Customer } from '../types/customer'

export function CustomersPage() {
  const { canManageCustomers: canEdit, canDeleteCustomers: canDelete } = usePermissions()

  const {
    paginatedCustomers: customers,
    pagination,
    listLoading,
    loading: mutating,
    fetchCustomersPage,
    deleteCustomer,
    bulkDeleteCustomers,
    error,
  } = useCustomerStore()
  const { page, setPage, query, setQuery, debouncedQuery, submitSearch } = usePagedListState()
  const [showForm, setShowForm] = useState(false)
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null)

  useMobileCreateAction(canEdit ? 'Thêm khách hàng' : null, canEdit ? () => setShowForm(true) : null)

  const [addressFilter, setAddressFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState('all')

  useEffect(() => {
    void fetchCustomersPage({
      page,
      pageSize: DEFAULT_PAGE_SIZE,
      ...(debouncedQuery ? { q: debouncedQuery } : {}),
      ...(typeFilter !== 'all' ? { customerType: typeFilter } : {}),
      ...(addressFilter !== 'all' ? { addressStatus: addressFilter } : {}),
    })
  }, [page, debouncedQuery, typeFilter, addressFilter, fetchCustomersPage])

  const handleDeleteCustomer = async (customer: Customer) => {
    if (!canDelete) return
    if (!window.confirm(`Bạn có chắc chắn muốn xóa khách hàng "${customer.fullName}"?`)) return
    await deleteCustomer(customer._id)
  }

  const hasFilter = Boolean(debouncedQuery || typeFilter !== 'all' || addressFilter !== 'all')

  return (
    <div className="min-w-0 space-y-5">
      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      <Reveal delay={40}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <ListToolbar
              query={query}
              onQueryChange={setQuery}
              onSubmit={submitSearch}
              placeholder="Tên, SĐT, email, địa chỉ, CCCD, MST, người đại diện..."
            >
              <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
                Loại khách hàng
                <select
                  value={typeFilter}
                  onChange={(e) => {
                    setTypeFilter(e.target.value)
                    setPage(1)
                  }}
                  className="field h-10"
                >
                  <option value="all">Tất cả</option>
                  <option value="individual">Cá nhân</option>
                  <option value="business">Doanh nghiệp</option>
                </select>
              </label>
              
              <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
                Địa chỉ
                <select
                  value={addressFilter}
                  onChange={(e) => {
                    setAddressFilter(e.target.value)
                    setPage(1)
                  }}
                  className="field h-10"
                >
                  <option value="all">Tất cả</option>
                  <option value="has-address">Đã có địa chỉ</option>
                  <option value="no-address">Chưa có địa chỉ</option>
                </select>
              </label>
            </ListToolbar>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowForm(true)}
              className="hidden gap-1.5 btn btn-soft shrink-0 px-4 py-2 text-sm h-10 md:inline-flex" title={'Thêm khách hàng'}>
              <IconPlus className="size-4 shrink-0" aria-hidden />
              <span className="max-sm:sr-only">Thêm khách hàng</span>
            </button>
          )}
        </div>
      </Reveal>

      <Reveal delay={80}>
        <div className="space-y-4">
          <CustomerTable
            customers={customers}
            loading={listLoading || mutating}
            canEdit={canEdit}
            canDelete={canDelete}
            onEdit={(customer) => setEditingCustomer(customer)}
            onDelete={handleDeleteCustomer}
            onBulkDelete={bulkDeleteCustomers}
            emptyMessage={
              !hasFilter
                ? 'Chưa có khách hàng nào.'
                : 'Không tìm thấy khách hàng phù hợp với tìm kiếm hoặc bộ lọc.'
            }
          />
          <PaginationBar
            pagination={pagination}
            loading={listLoading}
            itemLabel="khách hàng"
            onPageChange={setPage}
          />
        </div>
      </Reveal>

      {showForm && <CreateCustomerModal onClose={() => setShowForm(false)} />}

      <CustomerEditModal
        customer={editingCustomer}
        onClose={() => setEditingCustomer(null)}
      />
    </div>
  )
}
