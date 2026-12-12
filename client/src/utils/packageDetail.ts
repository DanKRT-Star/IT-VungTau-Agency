import type { Project, ProjectServiceItem } from '../types/project'
import type { ServiceCatalog, ServicePackage } from '../types/service'

export const MS_PER_DAY = 1000 * 60 * 60 * 24

export type PackageUsageFilter = 'running' | 'all'

export interface UsageRow {
  key: string
  project: Project
  item: ProjectServiceItem
  customerId: string
  customerName: string
  totalDuration: number
  renewalCount: number
  revenue: number
  cost: number
  isRunning: boolean
  daysRemaining: number | null
}

const refId = (ref: unknown): string => {
  if (typeof ref === 'object' && ref !== null && '_id' in ref) {
    return String((ref as { _id: string })._id)
  }
  return typeof ref === 'string' ? ref : ''
}

export const matchesPackage = (
  item: ProjectServiceItem,
  serviceId: string,
  pkg: ServicePackage
): boolean => {
  if (item.packageId) return String(item.packageId) === pkg._id
  return (
    refId(item.serviceId) === serviceId &&
    item.packageName === pkg.packageName &&
    refId(item.vendorId) === refId(pkg.vendorId)
  )
}

export const buildPackageUsageRows = (
  projects: Project[],
  service: ServiceCatalog,
  pkg: ServicePackage,
  now: number
): UsageRow[] => {
  const result: UsageRow[] = []

  for (const project of projects) {
    const customer =
      typeof project.customerId === 'object' && project.customerId !== null
        ? project.customerId
        : null

    for (const item of project.serviceItems || []) {
      if (!matchesPackage(item, service._id, pkg)) continue

      const renewals = item.renewals || []
      const status = item.status || 'ACTIVE'
      const running =
        (status === 'ACTIVE' || status === 'EXPIRING_SOON') &&
        (project.status === 'ACTIVE' || project.status === 'PAUSED')

      result.push({
        key: `${project._id}-${item._id || item.packageName}`,
        project,
        item,
        customerId: customer?._id || refId(project.customerId),
        customerName: customer?.fullName || '-',
        totalDuration: item.duration + renewals.reduce((s, r) => s + r.duration, 0),
        renewalCount: renewals.length,
        revenue:
          item.sellingPrice * item.duration +
          renewals.reduce((s, r) => s + r.sellingPrice * r.duration, 0),
        cost:
          item.costPrice * item.duration +
          renewals.reduce((s, r) => s + r.costPrice * r.duration, 0),
        isRunning: running,
        daysRemaining: item.endDate
          ? Math.ceil((new Date(item.endDate).getTime() - now) / MS_PER_DAY)
          : null,
      })
    }
  }

  return result
}