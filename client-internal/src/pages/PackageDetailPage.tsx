import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ServicePackageCatalogCard } from '../components/Service/ServicePackageCatalogCard'
import { ServicePackageUsageStats } from '../components/Service/ServicePackageUsageStats'
import { ServicePackageUsageTable } from '../components/Service/ServicePackageUsageTable'
import { ServicePackageModal } from '../components/Service/ServicePackageModal'
import { usePermissions } from '../hooks/usePermissions'
import { useProjectStore } from '../stores/useProjectStore'
import { useServiceStore } from '../stores/useServiceStore'
import { useVendorStore } from '../stores/useVendorStore'
import {
  buildPackageUsageRows,
  type PackageUsageFilter,
} from '../utils/packageDetail'

export function PackageDetailPage() {
  const { serviceId, packageId } = useParams<{ serviceId: string; packageId: string }>()
  const navigate = useNavigate()

  const { services, fetchServices, loading: serviceLoading } = useServiceStore()
  const { projects, fetchProjects } = useProjectStore()
  const { vendors, fetchVendorsAndSupporters } = useVendorStore()
  const { canManageServices } = usePermissions()

  const [filter, setFilter] = useState<PackageUsageFilter>('running')
  const [isEditing, setIsEditing] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    fetchServices()
    fetchProjects()
    fetchVendorsAndSupporters()
  }, [fetchServices, fetchProjects, fetchVendorsAndSupporters])

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])

  const service = useMemo(() => services.find((s) => s._id === serviceId), [services, serviceId])
  const pkg = useMemo(
    () => service?.packages.find((p) => p._id === packageId),
    [service, packageId]
  )

  const vendorName = useMemo(() => {
    if (!pkg) return ''
    if (typeof pkg.vendorId === 'object' && pkg.vendorId !== null) return pkg.vendorId.name
    return vendors.find((v) => v._id === pkg.vendorId)?.name || 'Không xác định'
  }, [pkg, vendors])

  const rows = useMemo(
    () => (service && pkg ? buildPackageUsageRows(projects, service, pkg, now) : []),
    [projects, service, pkg, now]
  )

  const stats = useMemo(() => {
    const running = rows.filter((r) => r.isRunning)
    const revenue = rows.reduce((s, r) => s + r.revenue, 0)
    const cost = rows.reduce((s, r) => s + r.cost, 0)
    const profit = revenue - cost

    return {
      usingProjects: new Set(running.map((r) => r.project._id)).size,
      runningItems: running.length,
      usingCustomers: new Set(running.map((r) => r.customerId)).size,
      sold: rows.length,
      renewals: rows.reduce((s, r) => s + r.renewalCount, 0),
      soldPeriods: rows.reduce((s, r) => s + r.totalDuration, 0),
      revenue,
      profit,
      margin: revenue > 0 ? (profit / revenue) * 100 : 0,
      expiring30: running.filter((r) => r.daysRemaining !== null && r.daysRemaining <= 30).length,
      expired: rows.filter((r) => (r.item.status || 'ACTIVE') === 'EXPIRED').length,
      cancelled: rows.filter((r) => r.item.status === 'CANCELLED').length,
    }
  }, [rows])

  const visibleRows = useMemo(() => {
    const list = filter === 'running' ? rows.filter((r) => r.isRunning) : rows
    return [...list].sort(
      (a, b) => (a.daysRemaining ?? Infinity) - (b.daysRemaining ?? Infinity)
    )
  }, [rows, filter])

  if (!service || !pkg) {
    if (serviceLoading) {
      return (
        <div className="space-y-4" role="status" aria-label="Đang tải thông tin gói">
          <div className="shimmer h-28 rounded-2xl" />
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="shimmer h-24 rounded-xl" />
            <div className="shimmer h-24 rounded-xl" />
            <div className="shimmer h-24 rounded-xl" />
          </div>
          <div className="shimmer h-56 rounded-2xl" />
        </div>
      )
    }
    return (
      <div className="rounded-2xl border border-line bg-surface/80 p-6 text-center">
        <p className="text-sm text-fg-muted">Không tìm thấy gói dịch vụ.</p>
        <button
          type="button"
          onClick={() => navigate('/services')}
          className="mt-3 text-xs font-semibold text-success transition-colors hover:underline"
        >
          ← Quay lại Dịch vụ & Gói
        </button>
      </div>
    )
  }

  const unitText = pkg.unitPeriod === 'YEAR' ? 'năm' : 'tháng'

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('/services')}
          className="inline-flex items-center text-xs font-semibold text-fg-soft transition-colors hover:text-fg"
        >
          ← Quay lại Dịch vụ & Gói
        </button>
      </div>

      <ServicePackageCatalogCard
        service={service}
        pkg={pkg}
        vendorName={vendorName}
        canEdit={canManageServices}
        onEdit={() => setIsEditing(true)}
      />

      <ServicePackageUsageStats stats={stats} unitText={unitText} />

      <ServicePackageUsageTable
        rows={rows}
        visibleRows={visibleRows}
        filter={filter}
        runningCount={stats.runningItems}
        unitText={unitText}
        onFilterChange={setFilter}
      />

      {isEditing && (
        <ServicePackageModal
          service={service}
          initialPackageId={pkg._id}
          onClose={() => setIsEditing(false)}
        />
      )}
    </div>
  )
}