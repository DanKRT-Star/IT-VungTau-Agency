import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useServiceStore } from '../stores/useServiceStore'
import { useVendorStore } from '../stores/useVendorStore'
import { useProjectStore } from '../stores/useProjectStore'
import { usePermissions } from '../hooks/usePermissions'
import { useMobileCreateAction } from '../hooks/useMobileCreateAction'
import { ServiceListSidebar } from '../components/Service/ServiceListSidebar'
import { ServicePackageModal } from '../components/Service/ServicePackageModal'
import { ServiceHeader } from '../components/Service/ServiceHeader'
import { ServicePackagesTab } from '../components/Service/ServicePackagesTab'
import { ServiceProjectsTab } from '../components/Service/ServiceProjectsTab'
import { Reveal } from '../components/Animation/Reveal'
import { EmptyState } from '../components/ui/EmptyState'
import { SegmentedTabs } from '../components/ui/SegmentedTabs'
import { buildServiceProjectData, isDomainService } from '../utils/serviceProjects'
import type { ServiceCatalog, ServicePackage } from '../types/service'

type ServiceSubTab = 'packages' | 'projects'

export function ServicesPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const queryServiceId = searchParams.get('serviceId') || ''
  const queryPackageId = searchParams.get('packageId') || ''

  const { services, deleteService, removePackage, fetchServices, error } = useServiceStore()
  const { fetchVendorsAndSupporters } = useVendorStore()
  const { projects, fetchProjects } = useProjectStore()

  const [selectedTabId, setSelectedTabId] = useState('')
  const [subTab, setSubTab] = useState<ServiceSubTab>('projects')

  const [modalServiceId, setModalServiceId] = useState<string | null>(null)
  // null = modal ở trạng thái tạo mới, có id = modal ở trạng thái cập nhật gói đó
  const [modalPackageId, setModalPackageId] = useState<string | null>(null)

  const { canManageServices: canEdit, canDeleteServices: canDelete } = usePermissions()

  useEffect(() => {
    fetchServices()
    fetchVendorsAndSupporters()
    fetchProjects()
  }, [fetchServices, fetchVendorsAndSupporters, fetchProjects])

  const preferredTabId = queryServiceId || selectedTabId
  const activeTabId =
    preferredTabId && services.some((s) => s._id === preferredTabId)
      ? preferredTabId
      : services[0]?._id || ''
  const service = services.find((s) => s._id === activeTabId)
  const domainMode = service ? isDomainService(service) : false

  const projectData = useMemo(
    () => (service ? buildServiceProjectData(service, projects) : { rows: [], tlds: [] }),
    [service, projects]
  )

  const modalService: ServiceCatalog | null = services.find((s) => s._id === modalServiceId) || null

  const openPackageModal = (serviceId: string, packageId: string | null) => {
    setModalServiceId(serviceId)
    setModalPackageId(packageId)
  }

  useMobileCreateAction(
    service && canEdit ? 'Thêm gói dịch vụ' : null,
    service && canEdit ? () => openPackageModal(service._id, null) : null
  )

  const handleSelectService = (serviceId: string) => {
    setSelectedTabId(serviceId)
    setSubTab('projects')
    if (queryServiceId) setSearchParams({}, { replace: true })
  }

  const closeModal = () => {
    setModalServiceId(null)
    setModalPackageId(null)
  }

  const handleRemovePackage = (target: ServiceCatalog, pkg: ServicePackage) => {
    if (!pkg._id) return
    const used = pkg.activeProjectCount ?? 0
    const message =
      used > 0
        ? `Gói "${pkg.packageName}" đang được ${used} dự án sử dụng. Các dự án đó vẫn giữ nguyên giá và thời hạn, nhưng gói sẽ không còn trong danh mục. Vẫn xóa?`
        : `Xóa gói "${pkg.packageName}"?`
    if (window.confirm(message)) removePackage(target._id, pkg._id)
  }

  const handleDeleteService = (target: ServiceCatalog) => {
    const used = target.packages.reduce((sum, p) => sum + (p.activeProjectCount ?? 0), 0)
    const message =
      used > 0
        ? `Loại dịch vụ "${target.name}" có gói đang được dùng trong ${used} lượt đăng ký. Vẫn xóa toàn bộ loại dịch vụ này?`
        : `Xóa loại dịch vụ "${target.name}"?`
    if (window.confirm(message)) deleteService(target._id)
  }

  return (
    <div className="min-w-0 space-y-5">
      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      <div className="grid min-w-0 gap-5 lg:grid-cols-3 lg:items-start">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          {!service ? (
            <Reveal delay={80}>
              <EmptyState>
                Chưa có loại dịch vụ nào. Thêm loại dịch vụ mới để bắt đầu.
              </EmptyState>
            </Reveal>
          ) : (
            <>
              <Reveal className="hidden md:block">
                <ServiceHeader
                  service={service}
                  canAdd={canEdit}
                  canDelete={canDelete}
                  onAddPackage={() => openPackageModal(service._id, null)}
                  onDelete={() => handleDeleteService(service)}
                />
              </Reveal>

              <Reveal delay={20}>
                <SegmentedTabs
                  ariaLabel="Nội dung loại dịch vụ"
                  value={subTab}
                  onChange={setSubTab}
                  options={[
                    {
                      value: 'projects',
                      label: `${domainMode ? 'Tên miền' : 'Dự án sử dụng'} (${projectData.rows.length})`,
                    },
                    { value: 'packages', label: `Gói dịch vụ (${service.packages.length})` },
                  ]}
                />
              </Reveal>

              {/* key theo loại dịch vụ: đổi loại thì bộ lọc/tìm kiếm tự reset */}
              {subTab === 'projects' ? (
                <ServiceProjectsTab
                  key={service._id}
                  rows={projectData.rows}
                  tlds={projectData.tlds}
                  domainMode={domainMode}
                />
              ) : (
                <ServicePackagesTab
                  key={service._id}
                  service={service}
                  packageIdFilter={queryPackageId}
                  canEdit={canEdit}
                  canDelete={canDelete}
                  onEdit={(pkg) => pkg._id && openPackageModal(service._id, pkg._id)}
                  onRemove={(pkg) => handleRemovePackage(service, pkg)}
                />
              )}
            </>
          )}
        </div>

        <ServiceListSidebar
          services={services}
          activeId={activeTabId}
          canCreate={canEdit}
          onSelect={handleSelectService}
        />
      </div>

      <ServicePackageModal
        service={modalService}
        initialPackageId={modalPackageId}
        onClose={closeModal}
      />
    </div>
  )
}
