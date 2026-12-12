import type { ServiceCatalog } from '../types/service'
import type { Project, ProjectServiceItem } from '../types/project'
import type { Vendor } from '../types/vendor'

export interface ServiceProjectRow {
  key: string
  project: Project
  projectName: string
  tld: string
  customerName: string
  packageName: string
  vendorName: string
  endDate?: string
  status: string
}

export interface TldOption {
  tld: string
  count: number
}

export interface ServiceProjectData {
  rows: ServiceProjectRow[]
  tlds: TldOption[]
}

export const refId = (ref: unknown): string => {
  if (typeof ref === 'object' && ref !== null && '_id' in ref)
    return String((ref as { _id: string })._id)
  return typeof ref === 'string' ? ref : ''
}

export const isDomainService = (service: ServiceCatalog) => {
  const code = (service.code || '').trim().toUpperCase()
  const name = (service.name || '').trim().toLowerCase()
  return (
    code === 'DOMAIN' || code.includes('DOMAIN') || name.includes('miền') || name.includes('domain')
  )
}

export const extractTld = (projectName: string): string => {
  const cleaned =
    projectName
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .split('/')[0] || ''
  if (!cleaned.includes('.')) return ''
  if (cleaned.endsWith('.com.vn')) return '.com.vn'
  if (cleaned.endsWith('.net.vn')) return '.net.vn'
  if (cleaned.endsWith('.org.vn')) return '.org.vn'
  if (cleaned.endsWith('.gov.vn')) return '.gov.vn'
  if (cleaned.endsWith('.edu.vn')) return '.edu.vn'
  const lastDot = cleaned.lastIndexOf('.')
  return lastDot >= 0 ? cleaned.slice(lastDot) : ''
}

const getVendorLabel = (vendorId: Vendor | string): string => {
  if (typeof vendorId === 'object' && vendorId !== null) {
    const v = vendorId as Vendor & { name?: string; vendorName?: string; fullName?: string }
    return (v.name || v.vendorName || v.fullName || '').trim()
  }
  return ''
}

/** Các dự án đang dùng một loại dịch vụ + thống kê đuôi miền (dùng cho dịch vụ tên miền) */
export function buildServiceProjectData(
  service: ServiceCatalog,
  projects: Project[]
): ServiceProjectData {
  const rows: ServiceProjectRow[] = []
  const tldCounts = new Map<string, number>()

  for (const project of projects) {
    const matchedItems = (project.serviceItems || []).filter(
      (item: ProjectServiceItem) => refId(item.serviceId) === service._id
    )
    if (matchedItems.length === 0) continue

    const customer =
      typeof project.customerId === 'object' && project.customerId !== null
        ? project.customerId
        : null
    const primaryItem = matchedItems[0]
    const projectName = project.projectName.trim()
    const tld = extractTld(projectName)

    if (tld) tldCounts.set(tld, (tldCounts.get(tld) || 0) + 1)

    const vendorNames = Array.from(
      new Set(matchedItems.map((it) => getVendorLabel(it.vendorId)).filter(Boolean))
    )

    rows.push({
      key: `${project._id}-${primaryItem._id || projectName}`,
      project,
      projectName,
      tld,
      customerName: customer?.fullName || '-',
      packageName: matchedItems.map((it) => it.packageName).join(', '),
      vendorName: vendorNames.join(', ') || '-',
      endDate: primaryItem.endDate,
      status: primaryItem.status || 'ACTIVE',
    })
  }

  const tlds = Array.from(tldCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tld, count]) => ({ tld, count }))

  return { rows, tlds }
}