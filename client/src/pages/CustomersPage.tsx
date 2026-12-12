import { useEffect, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useAuthStore } from '../stores/useAuthStore'
import { useCustomerStore } from '../stores/useCustomerStore'
import { CreateCustomerModal } from '../components/Customer/CustomerCreateModal'
import { CustomerEditModal } from '../components/Customer/CustomerEditModal'
import { CustomerTable } from '../components/Customer/CustomerTable'
import { Reveal } from '../components/Animation/Reveal'
import { ListToolbar } from '../components/ui/ListToolbar'
import { matchesSearch } from '../utils/search'
import { customerFilterSchema } from '../schemas/forms'
import type { Customer } from '../types/customer'
import type { z } from 'zod'

type CustomerFilterValues = z.infer<typeof customerFilterSchema>

export function CustomersPage() {
  const role = useAuthStore((s) => s.user?.role)
  const canEdit = role === 'admin' || role === 'pm'
  const canDelete = role === 'admin'

  const { customers, loading, fetchCustomers, deleteCustomer, error } = useCustomerStore()
  const [query, setQuery] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null)

  const { register, control } = useForm<CustomerFilterValues>({
    resolver: zodResolver(customerFilterSchema),
    defaultValues: { addressFilter: 'all', typeFilter: 'all' },
  })
  const addressFilter = useWatch({ control, name: 'addressFilter' })
  const typeFilter = useWatch({ control, name: 'typeFilter' })

  useEffect(() => {
    fetchCustomers()
  }, [fetchCustomers])

  const handleDeleteCustomer = async (customer: Customer) => {
    if (!canDelete) return
    if (!window.confirm(`Bạn có chắc chắn muốn xóa khách hàng "${customer.fullName}"?`)) return
    await deleteCustomer(customer._id)
  }

  const visibleCustomers = customers.filter((customer) => {
    const hasAddress = Boolean(customer.address?.trim())
    if (addressFilter === 'has-address' && !hasAddress) return false
    if (addressFilter === 'no-address' && hasAddress) return false

    // Khách hàng cũ chưa có customerType được coi là cá nhân
    const type = customer.customerType ?? 'individual'
    if (typeFilter !== 'all' && type !== typeFilter) return false

    return matchesSearch(
      query,
      customer.fullName,
      customer.phone,
      customer.email,
      customer.address,
      customer.cccd,
      customer.taxCode,
      customer.representativeName,
      customer.representativePhone
    )
  })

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
              placeholder="Tên, SĐT, email, địa chỉ, CCCD, MST, người đại diện..."
            >
              <label className="grid gap-1.5 text-xs font-medium text-mist-300">
                Loại khách hàng
                <select {...register('typeFilter')} className="field h-10 min-w-44">
                  <option value="all">Tất cả</option>
                  <option value="individual">Cá nhân</option>
                  <option value="business">Doanh nghiệp</option>
                </select>
              </label>
              <label className="grid gap-1.5 text-xs font-medium text-mist-300">
                Địa chỉ
                <select {...register('addressFilter')} className="field h-10 min-w-44">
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
              className="btn btn-soft shrink-0 px-4 py-2 text-sm h-10"
            >
              + Thêm khách hàng
            </button>
          )}
        </div>
      </Reveal>

      <Reveal delay={80}>
        <CustomerTable
          customers={visibleCustomers}
          loading={loading}
          canEdit={canEdit}
          canDelete={canDelete}
          onEdit={(customer) => setEditingCustomer(customer)}
          onDelete={handleDeleteCustomer}
          emptyMessage={
            customers.length === 0
              ? 'Chưa có khách hàng nào.'
              : 'Không tìm thấy khách hàng phù hợp với tìm kiếm hoặc bộ lọc.'
          }
        />
      </Reveal>

      {showForm && <CreateCustomerModal onClose={() => setShowForm(false)} />}

      <CustomerEditModal
        customer={editingCustomer}
        onClose={() => setEditingCustomer(null)}
      />
    </div>
  )
}