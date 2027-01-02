import { Fragment, useEffect, useMemo, useState } from 'react'
import { useServiceStore } from '../stores/useServiceStore'
import { useVendorStore } from '../stores/useVendorStore'
import { usePermissions } from '../hooks/usePermissions'
import { usePagedListState } from '../hooks/usePagedListState'
import { useMultiSelect } from '../hooks/useMultiSelect'
import { Reveal } from '../components/Animation/Reveal'
import { DataTable, TableLoadingRow, type TableColumn } from '../components/ui/DataTable'
import { PaginationBar } from '../components/ui/PaginationBar'
import { BulkActionBar, SelectionCheckbox } from '../components/ui/BulkActionBar'
import { PriceListRow, type PriceRow } from '../components/Service/PriceListRow'
import { DEFAULT_PAGE_SIZE } from '../types/pagination'
import type { ServiceCatalog, ServicePackage } from '../types/service'

const idOf = (ref: ServicePackage['vendorId']) =>
  typeof ref === 'object' && ref !== null ? ref._id : ref || ''

export function PriceListPage() {
  const {
    services,
    paginatedPackages,
    packagePagination,
    packageListLoading,
    loading: mutating,
    updatePackage,
    removePackage,
    bulkRemovePackages,
    fetchServices,
    fetchPackagesPage,
    error,
  } = useServiceStore()
  const { vendors, fetchVendorsAndSupporters } = useVendorStore()

  const {
    canManageServices: canEdit,
    canDeleteServices: canDelete,
    canViewVendors,
    canViewSupporters,
  } = usePermissions()
  const showActions = canEdit || canDelete

  const { page, setPage, query, setQuery, debouncedQuery, submitSearch } = usePagedListState()
  // Rỗng = hiện tất cả loại dịch vụ
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([])

  useEffect(() => {
    fetchServices()
    if (canViewVendors && canViewSupporters) {
      fetchVendorsAndSupporters()
    }
  }, [fetchServices, fetchVendorsAndSupporters, canViewVendors, canViewSupporters])

  useEffect(() => {
    void fetchPackagesPage({
      page,
      pageSize: DEFAULT_PAGE_SIZE,
      ...(debouncedQuery ? { q: debouncedQuery } : {}),
      ...(selectedServiceIds.length > 0 ? { serviceIds: selectedServiceIds.join(',') } : {}),
    })
  }, [page, debouncedQuery, selectedServiceIds, fetchPackagesPage])

  const totalPackages = services.reduce((sum, s) => sum + s.packages.length, 0)

  const rows = useMemo<PriceRow[]>(() => {
    const nameOf = (vendorId: ServicePackage['vendorId']) =>
      typeof vendorId === 'object' && vendorId !== null
        ? vendorId.name
        : (vendors.find((v) => v._id === vendorId)?.name ?? 'Không xác định')

    return paginatedPackages.map((pkg) => ({
      service: pkg.service,
      pkg,
      vendorName: nameOf(pkg.vendorId),
    }))
  }, [paginatedPackages, vendors])

  const groups = useMemo(() => {
    const grouped: Array<{
      service: Pick<ServiceCatalog, '_id' | 'name' | 'code'>
      rows: PriceRow[]
      offset: number
    }> = []

    for (const row of rows) {
      const lastGroup = grouped[grouped.length - 1]
      if (lastGroup && lastGroup.service._id === row.service._id) {
        lastGroup.rows.push(row)
      } else {
        grouped.push({
          service: row.service,
          rows: [row],
          offset: grouped.reduce((sum, g) => sum + g.rows.length, 0),
        })
      }
    }

    return grouped
  }, [rows])

  const selectablePackageIds = useMemo(
    () =>
      canDelete
        ? rows.filter((r) => (r.pkg.activeProjectCount ?? 0) === 0).map((r) => r.pkg._id)
        : [],
    [canDelete, rows]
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

  const busy = packageListLoading || mutating

  const columns: TableColumn[] = [
    ...(canDelete
      ? [
          {
            label: (
              <SelectionCheckbox
                checked={allSelected}
                indeterminate={someSelected}
                disabled={busy || selectablePackageIds.length === 0}
                onChange={toggleAll}
                aria-label="Chọn tất cả gói dịch vụ trên trang này"
              />
            ),
            className: 'w-10',
          },
        ]
      : []),
    { label: 'Gói dịch vụ' },
    { label: 'Giá nhập'},
    { label: 'Giá bán'},
    ...(showActions ? [{ label: 'Thao tác' }] : []),
  ]

  const toggleService = (id: string) => {
    setSelectedServiceIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
    setPage(1)
  }

  const handleSave = async (
    { service, pkg }: PriceRow,
    values: { costPrice: number; sellingPrice: number }
  ) => {
    // Gửi đủ các trường của gói (giống form sửa gói) để không phụ thuộc cách backend merge
    await updatePackage(service._id, pkg._id, {
      vendorId: idOf(pkg.vendorId),
      packageName: pkg.packageName,
      vatRate: pkg.vatRate,
      unitPeriod: pkg.unitPeriod,
      ...values,
    })
  }

  const handleDelete = ({ service, pkg }: PriceRow) => {
    const used = pkg.activeProjectCount ?? 0
    const message =
      used > 0
        ? `Gói "${pkg.packageName}" đang được ${used} dự án sử dụng. Các dự án đó vẫn giữ nguyên giá và thời hạn, nhưng gói sẽ không còn trong danh mục. Vẫn xóa?`
        : `Xóa gói "${pkg.packageName}"?`
    if (window.confirm(message)) void removePackage(service._id, pkg._id)
  }

  const handleBulkDelete = async () => {
    if (!canDelete || selectedCount === 0) return
    if (!window.confirm(`Bạn có chắc chắn muốn xóa ${selectedCount} gói dịch vụ đã chọn?`)) return

    const selectedSet = new Set(selectedIds)
    const items = rows
      .filter((r) => selectedSet.has(r.pkg._id))
      .map((r) => ({ serviceId: r.service._id, packageId: r.pkg._id }))

    const result = await bulkRemovePackages(items)
    if (result && result.deletedCount > 0) {
      clearSelection()
    }
  }

  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-xs font-medium transition-colors tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-warning ${
      active
        ? 'border-warning bg-warning/15 text-warning'
        : 'border-line-strong bg-surface text-fg-soft hover:border-warning/50 hover:text-fg'
    }`

  return (
    <div className="min-w-0 space-y-4">
      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      <Reveal>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            submitSearch()
          }}
          className="surface space-y-3 p-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="text-lg font-semibold tracking-tight text-fg">
              Bảng giá tổng hợp
            </h1>
            <span className="text-xs text-fg-muted tabular-nums">
              {packagePagination.total}/{totalPackages} gói
            </span>
          </div>

          <input
            type="search"
            aria-label="Tìm gói dịch vụ"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm theo tên gói, nhà cung cấp hoặc loại dịch vụ..."
            className="field h-10 w-full"
          />

          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Loại dịch vụ">
            <button
              type="button"
              aria-pressed={selectedServiceIds.length === 0}
              onClick={() => {
                setSelectedServiceIds([])
                setPage(1)
              }}
              className={chip(selectedServiceIds.length === 0)}
            >
              Tất cả ({totalPackages})
            </button>
            {services.map((s) => {
              const active = selectedServiceIds.includes(s._id)
              return (
                <button
                  key={s._id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleService(s._id)}
                  className={chip(active)}
                >
                  {s.name} ({s.packages.length})
                </button>
              )
            })}
          </div>
        </form>
      </Reveal>

      {canDelete && (
        <BulkActionBar
          selectedCount={selectedCount}
          totalSelectable={selectablePackageIds.length}
          allSelected={allSelected}
          someSelected={someSelected}
          loading={busy}
          itemLabel="gói dịch vụ"
          mobileOnlySelectAll
          onToggleAll={toggleAll}
          onClear={clearSelection}
          onDeleteSelected={() => void handleBulkDelete()}
        />
      )}

      {/* Không bọc Reveal: hàng tự trượt vào khi bảng xuất hiện (bảng dài khó chạm ngưỡng hiển thị của Reveal) */}
      {!packageListLoading && groups.length === 0 ? (
        <div className="surface p-8 text-center text-sm text-fg-muted">
          {totalPackages === 0 ? 'Chưa có gói dịch vụ nào.' : 'Không tìm thấy gói dịch vụ phù hợp.'}
        </div>
      ) : (
        <DataTable columns={columns}>
          {packageListLoading && groups.length === 0 ? (
            <TableLoadingRow colSpan={columns.length} label="Đang tải bảng giá gói dịch vụ" />
          ) : (
            groups.map(({ service, rows: groupRows, offset }) => (
              <Fragment key={service._id}>
                <tr className="border-y border-primary/25 bg-primary/12">
                  <th
                    colSpan={columns.length + 1}
                    scope="colgroup"
                    className="px-4 py-2.5 text-left text-xs font-semibold text-primary"
                  >
                    {service.name}
                    <span className="ml-2 font-normal text-fg-muted">
                      {service.code} · {groupRows.length} gói
                    </span>
                  </th>
                </tr>
                {groupRows.map((row, i) => {
                  const used = row.pkg.activeProjectCount ?? 0
                  return (
                    <PriceListRow
                      // đổi giá từ bên ngoài (sau khi lưu) thì dựng lại hàng để ô nhập lấy giá mới
                      key={`${row.pkg._id}-${row.pkg.costPrice}-${row.pkg.sellingPrice}`}
                      row={row}
                      index={offset + i}
                      canEdit={canEdit}
                      canDelete={canDelete}
                      selectionEnabled={canDelete}
                      selected={isSelected(row.pkg._id)}
                      selectDisabledReason={
                        used > 0 ? `Gói đang được ${used} dự án sử dụng, không thể xóa` : null
                      }
                      onToggleSelect={() => toggleOne(row.pkg._id)}
                      onSave={handleSave}
                      onDelete={handleDelete}
                    />
                  )
                })}
              </Fragment>
            ))
          )}
        </DataTable>
      )}

      <PaginationBar
        pagination={packagePagination}
        loading={packageListLoading}
        itemLabel="gói dịch vụ"
        onPageChange={setPage}
      />
    </div>
  )
}

export default PriceListPage
