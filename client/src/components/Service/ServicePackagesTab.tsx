import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useVendorStore } from '../../stores/useVendorStore'
import { packageFilterSchema } from '../../schemas/forms'
import { matchesSearch } from '../../utils/search'
import type { ServiceCatalog, ServicePackage } from '../../types/service'
import { Reveal } from '../Animation/Reveal'
import { EmptyState } from '../ui/EmptyState'
import { ListToolbar } from '../ui/ListToolbar'
import { ServicePackageCard } from './ServicePackageCard'
import type { z } from 'zod'

type PackageFilterValues = z.infer<typeof packageFilterSchema>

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
  const [query, setQuery] = useState('')
  const { register, control } = useForm<PackageFilterValues>({
    resolver: zodResolver(packageFilterSchema),
    defaultValues: { vendorFilter: '', periodFilter: 'all' },
  })
  const vendorFilter = useWatch({ control, name: 'vendorFilter' })
  const periodFilter = useWatch({ control, name: 'periodFilter' })

  const getVendorName = (vendorId: ServicePackage['vendorId']) => {
    if (typeof vendorId === 'object' && vendorId !== null) return vendorId.name
    const found = vendors.find((v) => v._id === vendorId)
    return found ? found.name : 'Không xác định'
  }

  const getVendorId = (vendorId: ServicePackage['vendorId']) =>
    typeof vendorId === 'object' && vendorId !== null ? vendorId._id : vendorId || ''

  if (service.packages.length === 0) {
    return (
      <Reveal delay={80}>
        <EmptyState>
          Loại dịch vụ này chưa có gói nào. Bấm "+ Thêm gói dịch vụ" để thêm gói đầu tiên.
        </EmptyState>
      </Reveal>
    )
  }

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

  return (
    <>
      <Reveal delay={40}>
        <ListToolbar
          query={query}
          onQueryChange={setQuery}
          placeholder="Tên gói hoặc nhà cung cấp..."
        >
          <label className="grid gap-1.5 text-xs font-medium text-mist-300">
            Nhà cung cấp
            <select {...register('vendorFilter')} className="field h-10 min-w-44">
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
            <select {...register('periodFilter')} className="field h-10 min-w-36">
              <option value="all">Tất cả chu kỳ</option>
              <option value="MONTH">Theo tháng</option>
              <option value="YEAR">Theo năm</option>
            </select>
          </label>
        </ListToolbar>
      </Reveal>

      
        {visiblePackages.length === 0 ? (
          <EmptyState>Không tìm thấy gói dịch vụ phù hợp.</EmptyState>
        ) : (
          
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-3">
              {visiblePackages.map((pkg, i) => (
                <Reveal delay={80}>
                  <ServicePackageCard
                    key={pkg._id || i}
                    pkg={pkg}
                    serviceId={service._id}
                    vendorName={getVendorName(pkg.vendorId)}
                    index={i}
                    canEdit={canEdit}
                    canDelete={canDelete}
                    onEdit={() => onEdit(pkg)}
                    onRemove={() => onRemove(pkg)}
                  />
                </Reveal>
              ))}
            </div>    
        )}
    </>
  )
}