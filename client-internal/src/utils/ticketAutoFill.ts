import type { ServiceCatalog } from '../types/service'
import type { ServiceTicketItemRef } from '../types/ticket'
import { todayInput, type DraftItem } from './projectDraft'

let autoFillSeq = 0

export const buildDraftItemsFromTicket = (
  ticketItems: ServiceTicketItemRef[] | undefined,
  services: ServiceCatalog[],
  vendorNameOf: (vendorId: string) => string,
  startDate = todayInput()
): { items: DraftItem[]; missingNames: string[] } => {
  const pkgLookup = new Map<
    string,
    { service: ServiceCatalog; pkg: ServiceCatalog['packages'][number] }
  >()
  for (const service of services) {
    for (const pkg of service.packages || []) {
      if (pkg._id) pkgLookup.set(String(pkg._id), { service, pkg })
    }
  }

  const items: DraftItem[] = []
  const missingNames: string[] = []

  for (const entry of ticketItems || []) {
    const match = entry.packageId ? pkgLookup.get(String(entry.packageId)) : undefined
    if (!match) {
      missingNames.push(entry.packageName || entry.packageId || 'Gói không xác định')
      continue
    }
    const { service, pkg } = match
    const vendorId =
      typeof pkg.vendorId === 'object' && pkg.vendorId !== null
        ? pkg.vendorId._id
        : String(pkg.vendorId || '')
    const vendorName =
      (typeof pkg.vendorId === 'object' && pkg.vendorId !== null ? pkg.vendorId.name : '') ||
      vendorNameOf(vendorId)

    items.push({
      uid: `ticket-${++autoFillSeq}-${pkg._id}`,
      serviceId: service._id,
      serviceName: service.name,
      vendorId,
      vendorName,
      packageId: pkg._id || null,
      packageName: entry.packageName || pkg.packageName,
      duration: Math.max(1, Math.floor(Number(entry.duration ?? 1)) || 1),
      durationUnit: pkg.unitPeriod,
      costPrice: Number(pkg.costPrice || 0),
      sellingPrice: Number(pkg.sellingPrice || 0),
      vatRate: Number(pkg.vatRate ?? 0),
      startDate,
    })
  }

  return { items, missingNames }
}
