import { useEffect, useState } from 'react'
import { useVendorStore } from '../stores/useVendorStore'
import { VendorCreateModal } from '../components/Vendor/VenderCreateModal'
import { SupporterCreateModal } from '../components/Supporter/SupporterCreateModal'
import { VendorTable } from '../components/Vendor/VendorTable'
import { SupporterTable } from '../components/Supporter/SupporterTable'
import { Reveal } from '../components/Animation/Reveal'
import { ListToolbar } from '../components/ui/ListToolbar'
import { SegmentedTabs } from '../components/ui/SegmentedTabs'
import { matchesSearch } from '../utils/search'
import { vendorAssignmentFilterSchema } from '../schemas/forms'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'

type AssignmentFilterValues = z.infer<typeof vendorAssignmentFilterSchema>
type VendorTab = 'vendors' | 'supporters'

export function VendorsPage() {
  const { vendors, supporters, fetchVendorsAndSupporters, error } = useVendorStore()
  const [activeTab, setActiveTab] = useState<VendorTab>('vendors')
  const [vendorQuery, setVendorQuery] = useState('')
  const [supporterQuery, setSupporterQuery] = useState('')
  const [showForm, setShowForm] = useState(false)

  const { register, control } = useForm<AssignmentFilterValues>({
    resolver: zodResolver(vendorAssignmentFilterSchema),
    defaultValues: { vendorAssignment: 'all', supporterAssignment: 'all' },
  })
  const vendorAssignment = useWatch({ control, name: 'vendorAssignment' })
  const supporterAssignment = useWatch({ control, name: 'supporterAssignment' })

  useEffect(() => {
    fetchVendorsAndSupporters()
  }, [fetchVendorsAndSupporters])

  const visibleVendors = vendors.filter((vendor) => {
    const supporter =
      typeof vendor.supporterId === 'object' && vendor.supporterId !== null
        ? vendor.supporterId
        : supporters.find((item) => item._id === vendor.supporterId)
    const hasSupporter = Boolean(vendor.supporterId)
    if (vendorAssignment === 'assigned' && !hasSupporter) return false
    if (vendorAssignment === 'unassigned' && hasSupporter) return false
    return matchesSearch(
      vendorQuery,
      vendor.name,
      vendor.taxCode,
      vendor.address,
      supporter?.fullName,
      supporter?.phone
    )
  })

  const visibleSupporters = supporters.filter((supporter) => {
    const managed = vendors.filter((vendor) =>
      typeof vendor.supporterId === 'object' && vendor.supporterId !== null
        ? vendor.supporterId._id === supporter._id
        : vendor.supporterId === supporter._id
    )
    if (supporterAssignment === 'assigned' && managed.length === 0) return false
    if (supporterAssignment === 'unassigned' && managed.length > 0) return false
    return matchesSearch(
      supporterQuery,
      supporter.fullName,
      supporter.phone,
      supporter.email,
      supporter.note,
      ...managed.map((vendor) => vendor.name)
    )
  })

  const addButton = (label: string) => (
    <button
      type="button"
      onClick={() => setShowForm(true)}
      className="btn btn-soft h-10 shrink-0 px-4 py-2 text-sm"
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
            { value: 'vendors', label: `Nhà cung cấp (${vendors.length})` },
            { value: 'supporters', label: `Người hỗ trợ (${supporters.length})` },
          ]}
        />
      </Reveal>

      {activeTab === 'vendors' ? (
        <>
          <Reveal delay={40}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <ListToolbar
                  query={vendorQuery}
                  onQueryChange={setVendorQuery}
                  placeholder="Tên, mã số thuế, người hỗ trợ..."
                >
                  <label className="grid gap-1.5 text-xs font-medium text-mist-300">
                    Người hỗ trợ
                    <select {...register('vendorAssignment')} className="field h-10 min-w-44">
                      <option value="all">Tất cả</option>
                      <option value="assigned">Đã phân công</option>
                      <option value="unassigned">Chưa phân công</option>
                    </select>
                  </label>
                </ListToolbar>
              </div>
              {addButton('+ Thêm nhà cung cấp')}
            </div>
          </Reveal>
          <Reveal delay={80}>
            <VendorTable
              vendors={visibleVendors}
              emptyMessage={
                vendors.length === 0
                  ? 'Chưa có nhà cung cấp nào.'
                  : 'Không tìm thấy nhà cung cấp phù hợp với tìm kiếm hoặc bộ lọc.'
              }
            />
          </Reveal>
        </>
      ) : (
        <>
          <Reveal delay={40}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <ListToolbar
                  query={supporterQuery}
                  onQueryChange={setSupporterQuery}
                  placeholder="Tên, số điện thoại, email, nhà cung cấp..."
                >
                  <label className="grid gap-1.5 text-xs font-medium text-mist-300">
                    Phân công
                    <select {...register('supporterAssignment')} className="field h-10 min-w-44">
                      <option value="all">Tất cả</option>
                      <option value="assigned">Đang phụ trách NCC</option>
                      <option value="unassigned">Chưa phụ trách NCC</option>
                    </select>
                  </label>
                </ListToolbar>
              </div>
              {addButton('+ Thêm người hỗ trợ')}
            </div>
          </Reveal>
          <Reveal delay={80}>
            <SupporterTable
              supporters={visibleSupporters}
              emptyMessage={
                supporters.length === 0
                  ? 'Chưa có người hỗ trợ nào.'
                  : 'Không tìm thấy người hỗ trợ phù hợp với tìm kiếm hoặc bộ lọc.'
              }
            />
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