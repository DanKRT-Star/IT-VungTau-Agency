import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import type { z } from 'zod'
import { Reveal } from '../components/Animation/Reveal'
import { VendorInfoCard } from '../components/Vendor/VendorInfoCard'
import { VendorServicesSection } from '../components/Vendor/VendorServicesSection'
import { vendorEditSchema } from '../schemas/forms'
import { useAuthStore } from '../stores/useAuthStore'
import { useServiceStore } from '../stores/useServiceStore'
import { useVendorStore } from '../stores/useVendorStore'

type VendorEditValues = z.infer<typeof vendorEditSchema>

export function VendorDetailPage() {
  const { id: vendorId } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const role = useAuthStore((s) => s.user?.role)
  const canEdit = role === 'admin' || role === 'pm'
  const canDelete = role === 'admin'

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

  const supporterName = useMemo(() => {
    if (!vendor?.supporterId) return 'Chưa phân công'
    if (typeof vendor.supporterId === 'object' && vendor.supporterId !== null) {
      return vendor.supporterId.fullName
    }
    const found = supporters.find((s) => s._id === vendor.supporterId)
    return found ? found.fullName : 'Không rõ'
  }, [vendor, supporters])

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

  const saveVendorInfo = async ({ name, taxCode, address, supporterId }: VendorEditValues) => {
    if (!vendor) return
    await updateVendor(vendor._id, {
      name,
      taxCode: taxCode.trim(),
      address: address.trim(),
      supporterId: supporterId || null,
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
        <p className="text-sm text-mist-300">Không tìm thấy thông tin nhà cung cấp.</p>
        <button
          type="button"
          onClick={() => navigate('/vendors')}
          className="mt-3 text-xs font-semibold text-rev hover:underline"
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
          className="inline-flex items-center text-xs font-medium text-mist-400 transition-colors hover:text-mist-100"
        >
          ← Quay lại danh sách Nhà cung cấp
        </button>

        {canDelete && (
          <button type="button" onClick={handleDeleteVendor} className="btn btn-danger">
            Xóa nhà cung cấp
          </button>
        )}
      </div>

      <Reveal>
        <VendorInfoCard
          vendor={vendor}
          supporters={supporters}
          supporterName={supporterName}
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