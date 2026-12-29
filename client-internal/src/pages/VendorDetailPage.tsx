import { Trash2 as IconTrash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import type { z } from 'zod'
import { Reveal } from '../components/Animation/Reveal'
import { VendorInfoCard } from '../components/Vendor/VendorInfoCard'
import { VendorServicesSection } from '../components/Vendor/VendorServicesSection'
import { vendorEditSchema } from '../schemas/forms'
import { usePermissions } from '../hooks/usePermissions'
import { useServiceStore } from '../stores/useServiceStore'
import { useVendorStore } from '../stores/useVendorStore'

type VendorEditValues = z.infer<typeof vendorEditSchema>

export function VendorDetailPage() {
  const { id: vendorId } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const { canManageVendors: canEdit, canDeleteVendors: canDelete } = usePermissions()

  const {
    vendors,
    supporters,
    fetchVendorById,
    fetchVendorsAndSupporters,
    updateVendor,
    deleteVendor,
    loading: vendorLoading,
    error: vendorError,
  } = useVendorStore()
  const { services, fetchServices } = useServiceStore()

  const [isEditingInfo, setIsEditingInfo] = useState(false)
  const [selectedTabId, setSelectedTabId] = useState<string>('')

  useEffect(() => {
    if (vendorId) void fetchVendorById(vendorId)
    // Form sửa cần danh sách người hỗ trợ
    void fetchVendorsAndSupporters()
    void fetchServices()
  }, [fetchVendorById, fetchVendorsAndSupporters, fetchServices, vendorId])

  const vendor = useMemo(
    () => vendors.find((v) => v._id === vendorId) || null,
    [vendors, vendorId]
  )

  const vendorServices = useMemo(() => {
    if (!vendorId) return []
    return services
      .map((service) => {
        const packages = (service.packages || []).filter((pkg) => {
          if (!pkg.vendorId) return false
          const pkgVendorId =
            typeof pkg.vendorId === 'object' && pkg.vendorId !== null
              ? pkg.vendorId._id
              : pkg.vendorId
          return String(pkgVendorId) === String(vendorId)
        })
        return { ...service, packages }
      })
      .filter((service) => service.packages.length > 0)
  }, [services, vendorId])

  const activeTab =
    selectedTabId && vendorServices.some((s) => s._id === selectedTabId)
      ? selectedTabId
      : vendorServices[0]?._id || ''

  const saveVendorInfo = async ({
    name,
    taxCode,
    address,
    pmSupporterId,
    salesSupporterId,
  }: VendorEditValues) => {
    if (!vendor) return
    await updateVendor(vendor._id, {
      name,
      taxCode: taxCode.trim(),
      address: address.trim(),
      ...(pmSupporterId && salesSupporterId
        ? { supporterIds: [pmSupporterId, salesSupporterId] }
        : {}),
    })
    if (!useVendorStore.getState().error) setIsEditingInfo(false)
  }

  const handleDeleteVendor = async () => {
    if (!vendor) return
    if (!window.confirm(`Bạn có chắc chắn muốn xóa nhà cung cấp "${vendor.name}"?`)) return
    await deleteVendor(vendor._id)
    if (!useVendorStore.getState().error) navigate('/vendors')
  }

  if (!vendor && vendorLoading) {
    return (
      <div className="space-y-5" role="status" aria-label="Đang tải thông tin nhà cung cấp">
        <div className="shimmer h-32 rounded-2xl" />
        <div className="shimmer h-64 rounded-2xl" />
      </div>
    )
  }

  if (!vendor) {
    return (
      <div className="surface p-8 text-center">
        <p className="text-sm text-fg-soft">Không tìm thấy thông tin nhà cung cấp.</p>
        <button
          type="button"
          onClick={() => navigate('/vendors')}
          className="mt-3 text-xs font-semibold text-success hover:underline"
        >
          ← Quay lại danh sách Nhà cung cấp
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('/vendors')}
          className="inline-flex items-center text-xs font-medium text-fg-muted transition-colors hover:text-fg"
        >
          ← Quay lại danh sách Nhà cung cấp
        </button>

        {canDelete && (
          <button type="button" onClick={handleDeleteVendor} className="gap-1.5 btn btn-danger" title={'Xóa nhà cung cấp'}>
            <IconTrash2 className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">Xóa nhà cung cấp</span>
          </button>
        )}
      </div>

      <Reveal>
        <VendorInfoCard
          vendor={vendor}
          supporters={supporters}
          isEditing={isEditingInfo}
          loading={vendorLoading}
          onStartEdit={canEdit ? () => setIsEditingInfo(true) : undefined}
          onCancelEdit={() => setIsEditingInfo(false)}
          onSave={saveVendorInfo}
        />
      </Reveal>

      {vendorError && (
        <div role="alert" className="alert-error">
          {vendorError}
        </div>
      )}

      <Reveal delay={80}>
        <VendorServicesSection
          vendorName={vendor.name}
          vendorServices={vendorServices}
          activeTab={activeTab}
          onTabChange={setSelectedTabId}
        />
      </Reveal>
    </div>
  )
}
