import { useEffect, useState } from 'react'
import { useVendorStore } from '../stores/useVendorStore'
import { usePagedListState } from '../hooks/usePagedListState'
import { VendorCreateModal } from '../components/Vendor/VendorCreateModal'
import { SupporterCreateModal } from '../components/Supporter/SupporterCreateModal'
import { VendorTable } from '../components/Vendor/VendorTable'
import { SupporterTable } from '../components/Supporter/SupporterTable'
import { Reveal } from '../components/Animation/Reveal'
import { ListToolbar } from '../components/ui/ListToolbar'
import { PaginationBar } from '../components/ui/PaginationBar'
import { SegmentedTabs } from '../components/ui/SegmentedTabs'
import { DEFAULT_PAGE_SIZE } from '../types/pagination'
import { usePermissions } from '../hooks/usePermissions'
import { useMobileCreateAction } from '../hooks/useMobileCreateAction'

type VendorTab = 'vendors' | 'supporters'

export function VendorsPage() {
  const {
    paginatedVendors: vendors,
    vendorPagination,
    vendorListLoading,
    paginatedSupporters: supporters,
    supporterPagination,
    supporterListLoading,
    fetchVendorsPage,
    fetchSupportersPage,
    error,
  } = useVendorStore()
  const { canViewVendors, canViewSupporters, canManageVendors, canManageSupporters } =
    usePermissions()
  // Tab mặc định là tab đầu tiên mà người dùng được xem
  const [chosenTab, setActiveTab] = useState<VendorTab | null>(null)
  const activeTab: VendorTab =
    chosenTab && (chosenTab === 'vendors' ? canViewVendors : canViewSupporters)
      ? chosenTab
      : canViewVendors
        ? 'vendors'
        : 'supporters'
  const [showForm, setShowForm] = useState(false)

  const canCreateInActiveTab =
    activeTab === 'vendors' ? canManageVendors : canManageSupporters
  const mobileCreateLabel =
    activeTab === 'vendors' ? 'Thêm nhà cung cấp' : 'Thêm người hỗ trợ'
  useMobileCreateAction(
    canCreateInActiveTab ? mobileCreateLabel : null,
    canCreateInActiveTab ? () => setShowForm(true) : null
  )

  const vendorSearch = usePagedListState()
  const supporterSearch = usePagedListState()
  const [vendorAssignment, setVendorAssignment] = useState('all')
  const [supporterAssignment, setSupporterAssignment] = useState('all')

  useEffect(() => {
    if (!canViewVendors) return
    void fetchVendorsPage({
      page: vendorSearch.page,
      pageSize: DEFAULT_PAGE_SIZE,
      ...(vendorSearch.debouncedQuery ? { q: vendorSearch.debouncedQuery } : {}),
      ...(vendorAssignment !== 'all' ? { assignment: vendorAssignment } : {}),
    })
  }, [
    canViewVendors,
    vendorSearch.page,
    vendorSearch.debouncedQuery,
    vendorAssignment,
    fetchVendorsPage,
  ])

  useEffect(() => {
    if (!canViewSupporters) return
    void fetchSupportersPage({
      page: supporterSearch.page,
      pageSize: DEFAULT_PAGE_SIZE,
      ...(supporterSearch.debouncedQuery ? { q: supporterSearch.debouncedQuery } : {}),
      ...(supporterAssignment !== 'all' ? { assignment: supporterAssignment } : {}),
    })
  }, [
    canViewSupporters,
    supporterSearch.page,
    supporterSearch.debouncedQuery,
    supporterAssignment,
    fetchSupportersPage,
  ])

  const hasVendorFilter = Boolean(vendorSearch.debouncedQuery || vendorAssignment !== 'all')
  const hasSupporterFilter = Boolean(
    supporterSearch.debouncedQuery || supporterAssignment !== 'all'
  )

  const addButton = (label: string) => (
    <button
      type="button"
      onClick={() => setShowForm(true)}
      className="hidden btn btn-soft h-10 shrink-0 px-4 py-2 text-sm md:inline-flex"
    >
      {label}
    </button>
  )

  return (
    <div className="min-w-0 space-y-5">
      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      <Reveal>
        <SegmentedTabs
          ariaLabel="Danh mục nhà cung cấp và người hỗ trợ"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            ...(canViewVendors
              ? [{ value: 'vendors' as const, label: `Nhà cung cấp (${vendorPagination.total})` }]
              : []),
            ...(canViewSupporters
              ? [
                  {
                    value: 'supporters' as const,
                    label: `Người hỗ trợ (${supporterPagination.total})`,
                  },
                ]
              : []),
          ]}
        />
      </Reveal>

      {activeTab === 'vendors' ? (
        <>
          <Reveal delay={40}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <ListToolbar
                  query={vendorSearch.query}
                  onQueryChange={vendorSearch.setQuery}
                  onSubmit={vendorSearch.submitSearch}
                  placeholder="Tên, mã số thuế, người hỗ trợ..."
                >
                  <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
                    Người hỗ trợ
                    <select
                      value={vendorAssignment}
                      onChange={(e) => {
                        setVendorAssignment(e.target.value)
                        vendorSearch.setPage(1)
                      }}
                      className="field h-10 min-w-44"
                    >
                      <option value="all">Tất cả</option>
                      <option value="assigned">Đã phân công</option>
                      <option value="unassigned">Chưa phân công</option>
                    </select>
                  </label>
                </ListToolbar>
              </div>
              {canManageVendors && addButton('Thêm nhà cung cấp')}
            </div>
          </Reveal>
          <Reveal delay={80}>
            <div className="space-y-4">
              <VendorTable
                vendors={vendors}
                loading={vendorListLoading}
                emptyMessage={
                  !hasVendorFilter
                    ? 'Chưa có nhà cung cấp nào.'
                    : 'Không tìm thấy nhà cung cấp phù hợp với tìm kiếm hoặc bộ lọc.'
                }
              />
              <PaginationBar
                pagination={vendorPagination}
                loading={vendorListLoading}
                itemLabel="nhà cung cấp"
                onPageChange={vendorSearch.setPage}
              />
            </div>
          </Reveal>
        </>
      ) : (
        <>
          <Reveal delay={40}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <ListToolbar
                  query={supporterSearch.query}
                  onQueryChange={supporterSearch.setQuery}
                  onSubmit={supporterSearch.submitSearch}
                  placeholder="Tên, số điện thoại, email, nhà cung cấp..."
                >
                  <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
                    Phân công
                    <select
                      value={supporterAssignment}
                      onChange={(e) => {
                        setSupporterAssignment(e.target.value)
                        supporterSearch.setPage(1)
                      }}
                      className="field h-10 min-w-44"
                    >
                      <option value="all">Tất cả</option>
                      <option value="assigned">Đang phụ trách NCC</option>
                      <option value="unassigned">Chưa phụ trách NCC</option>
                    </select>
                  </label>
                </ListToolbar>
              </div>
              {canManageSupporters && addButton('Thêm người hỗ trợ')}
            </div>
          </Reveal>
          <Reveal delay={80}>
            <div className="space-y-4">
              <SupporterTable
                supporters={supporters}
                loading={supporterListLoading}
                emptyMessage={
                  !hasSupporterFilter
                    ? 'Chưa có người hỗ trợ nào.'
                    : 'Không tìm thấy người hỗ trợ phù hợp với tìm kiếm hoặc bộ lọc.'
                }
              />
              <PaginationBar
                pagination={supporterPagination}
                loading={supporterListLoading}
                itemLabel="người hỗ trợ"
                onPageChange={supporterSearch.setPage}
              />
            </div>
          </Reveal>
        </>
      )}

      {showForm &&
        (activeTab === 'vendors' ? (
          <VendorCreateModal onClose={() => setShowForm(false)} />
        ) : (
          <SupporterCreateModal onClose={() => setShowForm(false)} />
        ))}
    </div>
  )
}
