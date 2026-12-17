import { useMemo, useState } from 'react'
import { useServiceStore } from '../../stores/useServiceStore'
import { useVendorStore } from '../../stores/useVendorStore'
import { useMultiSelect } from '../../hooks/useMultiSelect'
import { matchesSearch } from '../../utils/search'
import { WORKSPACE_PAGE_SIZE, type PaginationMeta } from '../../types/pagination'
import type { ServiceCatalog, ServicePackage } from '../../types/service'
import { Reveal } from '../Animation/Reveal'
import { BulkActionBar } from '../ui/BulkActionBar'
import { EmptyState } from '../ui/EmptyState'
import { ListToolbar } from '../ui/ListToolbar'
import { PaginationBar } from '../ui/PaginationBar'
import { ServicePackageCard } from './ServicePackageCard'

interface Props {
  service: ServiceCatalog
  /** Khi vào từ link ?packageId=..., chỉ hiện đúng gói đó */
  packageIdFilter?: string
  canEdit: boolean
  canDelete: boolean
  onEdit: (pkg: ServicePackage) => void
  onRemove: (pkg: ServicePackage) => void
}

export function ServicePackagesTab({
  service,
  packageIdFilter = '',
  canEdit,
  canDelete,
  onEdit,
  onRemove,
}: Props) {
  const { vendors } = useVendorStore()
  const { loading, bulkRemovePackages } = useServiceStore()
  const [query, setQuery] = useState('')
  const [vendorFilter, setVendorFilter] = useState('')
  const [periodFilter, setPeriodFilter] = useState('all')
  const [page, setPage] = useState(1)

  const getVendorName = (vendorId: ServicePackage['vendorId']) => {
    if (typeof vendorId === 'object' && vendorId !== null) return vendorId.name
    const found = vendors.find((v) => v._id === vendorId)
    return found ? found.name : 'Không xác định'
  }

  const getVendorId = (vendorId: ServicePackage['vendorId']) =>
    typeof vendorId === 'object' && vendorId !== null ? vendorId._id : vendorId || ''

  const vendorOptions = service.packages.reduce<{ id: string; name: string }[]>((options, pkg) => {
    const id = getVendorId(pkg.vendorId)
    if (!options.some((option) => option.id === id)) {
      options.push({ id, name: getVendorName(pkg.vendorId) })
    }
    return options
  }, [])

  const visiblePackages = service.packages.filter((pkg) => {
    if (packageIdFilter && pkg._id !== packageIdFilter) return false
    if (vendorFilter && getVendorId(pkg.vendorId) !== vendorFilter) return false
    if (periodFilter !== 'all' && pkg.unitPeriod !== periodFilter) return false
    return matchesSearch(query, pkg.packageName, getVendorName(pkg.vendorId))
  })

  const pageSize = WORKSPACE_PAGE_SIZE
  const totalPages = Math.max(Math.ceil(visiblePackages.length / pageSize), 1)
  const safePage = Math.min(page, totalPages)
  const pagedPackages = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return visiblePackages.slice(start, start + pageSize)
  }, [visiblePackages, safePage, pageSize])

  const pagination: PaginationMeta = {
    page: safePage,
    pageSize,
    total: visiblePackages.length,
    totalPages: visiblePackages.length > 0 ? totalPages : 0,
  }

  const selectablePackageIds = useMemo(
    () =>
      canDelete
        ? pagedPackages
            .filter((pkg) => Boolean(pkg._id) && (pkg.activeProjectCount ?? 0) === 0)
            .map((pkg) => pkg._id!)
        : [],
    [canDelete, pagedPackages]
  )

  const {
    selectedIds,
    selectedCount,
    allSelected,
    someSelected,
    isSelected,
    toggleOne,
    toggleAll,
    clearSelection,
  } = useMultiSelect(selectablePackageIds)

  const handleBulkDelete = async () => {
    if (!canDelete || selectedCount === 0) return
    if (!window.confirm(`Bạn có chắc chắn muốn xóa ${selectedCount} gói dịch vụ đã chọn?`)) return

    const result = await bulkRemovePackages(
      selectedIds.map((packageId) => ({ serviceId: service._id, packageId }))
    )
    if (result && result.deletedCount > 0) {
      clearSelection()
    }
  }

  if (service.packages.length === 0) {
    return (
      <Reveal delay={80}>
        <EmptyState>
          Loại dịch vụ này chưa có gói nào. Bấm "+ Thêm gói dịch vụ" để thêm gói đầu tiên.
        </EmptyState>
      </Reveal>
    )
  }

  return (
    <>
      <Reveal delay={40}>
        <ListToolbar
          query={query}
          onQueryChange={(value) => {
            setQuery(value)
            setPage(1)
          }}
          placeholder="Tên gói hoặc nhà cung cấp..."
        >
          <label className="grid gap-1.5 text-xs font-medium text-mist-300">
            Nhà cung cấp
            <select
              value={vendorFilter}
              onChange={(e) => {
                setVendorFilter(e.target.value)
                setPage(1)
              }}
              className="field h-10 min-w-44"
            >
              <option value="">Tất cả nhà cung cấp</option>
              {vendorOptions.map((vendor) => (
                <option key={vendor.id} value={vendor.id}>
                  {vendor.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-xs font-medium text-mist-300">
            Chu kỳ
            <select
              value={periodFilter}
              onChange={(e) => {
                setPeriodFilter(e.target.value)
                setPage(1)
              }}
              className="field h-10 min-w-36"
            >
              <option value="all">Tất cả chu kỳ</option>
              <option value="MONTH">Theo tháng</option>
              <option value="YEAR">Theo năm</option>
            </select>
          </label>
        </ListToolbar>
      </Reveal>

      {canDelete && pagedPackages.length > 0 && (
        <BulkActionBar
          selectedCount={selectedCount}
          totalSelectable={selectablePackageIds.length}
          allSelected={allSelected}
          someSelected={someSelected}
          loading={loading}
          itemLabel="gói dịch vụ"
          alwaysShowSelectAll
          onToggleAll={toggleAll}
          onClear={clearSelection}
          onDeleteSelected={() => void handleBulkDelete()}
        />
      )}

      {visiblePackages.length === 0 ? (
        <EmptyState>Không tìm thấy gói dịch vụ phù hợp.</EmptyState>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-3">
            {pagedPackages.map((pkg, i) => {
              const used = pkg.activeProjectCount ?? 0
              return (
                <Reveal key={pkg._id || i} delay={80}>
                  <ServicePackageCard
                    pkg={pkg}
                    serviceId={service._id}
                    vendorName={getVendorName(pkg.vendorId)}
                    index={i}
                    canEdit={canEdit}
                    canDelete={canDelete}
                    selectionEnabled={canDelete}
                    selected={pkg._id ? isSelected(pkg._id) : false}
                    selectDisabledReason={
                      used > 0 ? `Gói đang được ${used} dự án sử dụng, không thể xóa` : null
                    }
                    onToggleSelect={() => pkg._id && toggleOne(pkg._id)}
                    onEdit={() => onEdit(pkg)}
                    onRemove={() => onRemove(pkg)}
                  />
                </Reveal>
              )
            })}
          </div>
          <PaginationBar
            pagination={pagination}
            itemLabel="gói dịch vụ"
            onPageChange={setPage}
          />
        </div>
      )}
    </>
  )
}
