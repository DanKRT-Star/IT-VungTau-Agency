import { Fragment, useEffect, useMemo, useState } from 'react'
import { useServiceStore } from '../stores/useServiceStore'
import { useVendorStore } from '../stores/useVendorStore'
import { useAuthStore } from '../stores/useAuthStore'
import { Reveal } from '../components/Animation/Reveal'
// Đổi đường dẫn cho đúng vị trí DataTable.tsx trong dự án của bạn
import { DataTable, type TableColumn } from '../components/ui/DataTable'
import { PriceListRow, type PriceRow } from '../components/Service/PriceListRow'
import type { ServicePackage } from '../types/service'
import { matchesSearch } from '../utils/search'

const idOf = (ref: ServicePackage['vendorId']) =>
  typeof ref === 'object' && ref !== null ? ref._id : ref || ''

export function PriceListPage() {
  const { services, updatePackage, removePackage, fetchServices, error } = useServiceStore()
  const { vendors, fetchVendorsAndSupporters } = useVendorStore()

  const role = useAuthStore((s) => s.user?.role)
  const canEdit = role === 'admin' || role === 'pm'
  const canDelete = role === 'admin'
  const showActions = canEdit || canDelete

  const [query, setQuery] = useState('')
  // Rỗng = hiện tất cả loại dịch vụ
  const [selectedIds, setSelectedIds] = useState<string[]>([])

  useEffect(() => {
    fetchServices()
    fetchVendorsAndSupporters()
  }, [fetchServices, fetchVendorsAndSupporters])

  const totalPackages = services.reduce((sum, s) => sum + s.packages.length, 0)

  const groups = useMemo(() => {
    const nameOf = (vendorId: ServicePackage['vendorId']) =>
      typeof vendorId === 'object' && vendorId !== null
        ? vendorId.name
        : (vendors.find((v) => v._id === vendorId)?.name ?? 'Không xác định')

    const filtered = services
      .filter((s) => selectedIds.length === 0 || selectedIds.includes(s._id))
      .map((service) => ({
        service,
        rows: service.packages
          .filter((pkg): pkg is ServicePackage & { _id: string } => Boolean(pkg._id))
          .map((pkg) => ({ service, pkg, vendorName: nameOf(pkg.vendorId) }))
          .filter((row) => matchesSearch(query, row.pkg.packageName, row.vendorName, service.name)),
      }))
      .filter((group) => group.rows.length > 0)

    // offset = số hàng đứng trước nhóm này, để hiệu ứng so le chạy liên tục qua các nhóm
    return filtered.map((group, i) => ({
      ...group,
      offset: filtered.slice(0, i).reduce((sum, g) => sum + g.rows.length, 0),
    }))
  }, [services, vendors, selectedIds, query])

  const visibleCount = groups.reduce((sum, g) => sum + g.rows.length, 0)

  const columns: TableColumn[] = [
    { label: 'Gói dịch vụ' },
    { label: 'Giá nhập', align: 'right' },
    { label: 'Giá bán', align: 'right' },
    ...(showActions ? [{ label: 'Thao tác' }] : []),
  ]

  const toggleService = (id: string) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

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
    if (window.confirm(message)) removePackage(service._id, pkg._id)
  }

  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-xs font-medium transition-colors tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-warning ${
      active
        ? 'border-warning bg-warning/15 text-warning'
        : 'border-ink-600 bg-ink-800 text-mist-300 hover:border-warning/50 hover:text-mist-100'
    }`

  return (
    <div className="min-w-0 space-y-4">
      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      <Reveal>
        <div className="surface space-y-3 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="text-lg font-semibold tracking-tight text-mist-100">
              Bảng giá tổng hợp
            </h1>
            <span className="text-xs text-mist-400 tabular-nums">
              {visibleCount}/{totalPackages} gói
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
              aria-pressed={selectedIds.length === 0}
              onClick={() => setSelectedIds([])}
              className={chip(selectedIds.length === 0)}
            >
              Tất cả ({totalPackages})
            </button>
            {services.map((s) => {
              const active = selectedIds.includes(s._id)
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
        </div>
      </Reveal>

      {/* Không bọc Reveal: hàng tự trượt vào khi bảng xuất hiện (bảng dài khó chạm ngưỡng hiển thị của Reveal) */}
      {groups.length === 0 ? (
        <div className="surface p-8 text-center text-sm text-mist-400">
          {totalPackages === 0 ? 'Chưa có gói dịch vụ nào.' : 'Không tìm thấy gói dịch vụ phù hợp.'}
        </div>
      ) : (
        <DataTable columns={columns}>
          {groups.map(({ service, rows, offset }) => (
            <Fragment key={service._id}>
              <tr className="bg-ink-900/40">
                <th
                  colSpan={columns.length}
                  scope="colgroup"
                  className="px-4 py-2 text-left text-xs font-semibold text-mist-100"
                >
                  {service.name}
                  <span className="ml-2 font-normal text-mist-400">
                    {service.code} · {rows.length} gói
                  </span>
                </th>
              </tr>
              {rows.map((row, i) => (
                <PriceListRow
                  // đổi giá từ bên ngoài (sau khi lưu) thì dựng lại hàng để ô nhập lấy giá mới
                  key={`${row.pkg._id}-${row.pkg.costPrice}-${row.pkg.sellingPrice}`}
                  row={row}
                  index={offset + i}
                  canEdit={canEdit}
                  canDelete={canDelete}
                  onSave={handleSave}
                  onDelete={handleDelete}
                />
              ))}
            </Fragment>
          ))}
        </DataTable>
      )}
    </div>
  )
}

export default PriceListPage