import { useCallback, useMemo, useRef, useState } from 'react'
import { useVendorStore } from '../stores/useVendorStore'
import type { ServiceCatalog, ServicePackage } from '../types/service'
import { resolveVendor, type DraftItem } from '../utils/projectDraft'

interface AddOptions {
  duration: number
  startDate: string
  // Ghi đè tên gói (dùng cho gói tên miền: tên gói = tên miền đầy đủ)
  packageName?: string
}

// Quản lý danh sách gói đang soạn: thêm / sửa / bỏ, dùng chung cho form tạo và sửa dự án
export function useDraftItems(initial: DraftItem[] = []) {
  const vendors = useVendorStore((s) => s.vendors)
  const nextUid = useRef(1)
  const [items, setItems] = useState<DraftItem[]>(initial)

  const vendorOf = useCallback(
    (vendorId: ServicePackage['vendorId']) => resolveVendor(vendors, vendorId),
    [vendors]
  )

  const isAdded = useCallback(
    (serviceId: string, pkg: ServicePackage) =>
      !!pkg._id && items.some((i) => i.serviceId === serviceId && i.packageId === pkg._id),
    [items]
  )

  const addPackage = useCallback(
    (service: ServiceCatalog, pkg: ServicePackage, options: AddOptions) => {
      const vendor = vendorOf(pkg.vendorId)
      const item: DraftItem = {
        uid: `draft-${nextUid.current++}`,
        serviceId: service._id,
        serviceName: service.name,
        vendorId: vendor.id,
        vendorName: vendor.name,
        packageId: pkg._id || null,
        packageName: options.packageName ?? pkg.packageName,
        duration: options.duration,
        durationUnit: pkg.unitPeriod,
        costPrice: pkg.costPrice,
        sellingPrice: pkg.sellingPrice,
        vatRate: pkg.vatRate,
        startDate: options.startDate,
      }
      setItems((prev) => [...prev, item])
      return item
    },
    [vendorOf]
  )

  const updateItem = useCallback(
    (uid: string, patch: Partial<DraftItem>) =>
      setItems((prev) => prev.map((i) => (i.uid === uid ? { ...i, ...patch } : i))),
    []
  )

  const removeItem = useCallback(
    (uid: string) => setItems((prev) => prev.filter((i) => i.uid !== uid)),
    []
  )

  return useMemo(
    () => ({ items, setItems, vendorOf, isAdded, addPackage, updateItem, removeItem }),
    [items, vendorOf, isAdded, addPackage, updateItem, removeItem]
  )
}
