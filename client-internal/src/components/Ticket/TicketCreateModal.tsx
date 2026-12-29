import { Plus as IconPlus, Trash2, X as IconX } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useCustomerStore } from '../../stores/useCustomerStore'
import { useProjectStore } from '../../stores/useProjectStore'
import { useServiceStore } from '../../stores/useServiceStore'
import { useTicketStore } from '../../stores/useTicketStore'
import { useVendorStore } from '../../stores/useVendorStore'
import type { Customer, CustomerType } from '../../types/customer'
import type { ServicePackage } from '../../types/service'
import type { TicketType } from '../../types/ticket'
import { formatVND } from '../../utils/format'
import {
  buildPreviewDomainName,
  isDomain,
  isValidDomainBaseName,
  isValidFullDomain,
  periodLabel,
  resolveVendor,
} from '../../utils/projectDraft'
import { PackagePicker } from '../Project/draft/PackagePicker'
import { FormModal } from '../ui/FormModal'
import { SearchableSelect } from '../ui/SearchAbleSelect'

interface Props {
  onClose: () => void
  onCreated?: (ticketId: string) => void
  defaultCustomerId?: string
}

interface ProfileFormState {
  customerType: CustomerType
  fullName: string
  phone: string
  email: string
  address: string
  cccd: string
  taxCode: string
  representativeName: string
  representativePhone: string
}

const fromCustomer = (customer: Customer): ProfileFormState => ({
  customerType: customer.customerType ?? 'individual',
  fullName: customer.fullName ?? '',
  phone: customer.phone ?? '',
  email: customer.email ?? '',
  address: customer.address ?? '',
  cccd: customer.cccd ?? '',
  taxCode: customer.taxCode ?? '',
  representativeName: customer.representativeName ?? '',
  representativePhone: customer.representativePhone ?? '',
})

export function TicketCreateModal({ onClose, onCreated, defaultCustomerId = '' }: Props) {
  const { customers, fetchCustomers } = useCustomerStore()
  const { projects, fetchProjects } = useProjectStore()
  const { services, fetchServices } = useServiceStore()
  const { vendors, fetchVendorsAndSupporters } = useVendorStore()
  const { createTicket, submitting, error, clearError } = useTicketStore()

  const [customerId, setCustomerId] = useState(defaultCustomerId)
  const [projectId, setProjectId] = useState('')
  const [type, setType] = useState<TicketType>('OTHER')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [profileForm, setProfileForm] = useState<ProfileFormState | null>(null)
  const [hasExistingDomain, setHasExistingDomain] = useState(false)
  const [domainChoiceSelected, setDomainChoiceSelected] = useState(false)
  const [domainBaseName, setDomainBaseName] = useState('')
  const [domainDuration, setDomainDuration] = useState(1)
  const [domainKeyword, setDomainKeyword] = useState('')
  const [proposedProjectName, setProposedProjectName] = useState('')
  const [proposedDevFee, setProposedDevFee] = useState(0)
  const [catalogItems, setCatalogItems] = useState<
    Array<{ packageId: string; duration: number; packageName?: string }>
  >([])
  const [itemSelections, setItemSelections] = useState<Record<string, { checked: boolean; duration: number }>>({})
  const [cancelAction, setCancelAction] = useState<'CANCEL' | 'UNDO_CANCEL'>('CANCEL')
  const [localError, setLocalError] = useState<string | null>(null)

  useEffect(() => {
    clearError()
    if (customers.length === 0) void fetchCustomers()
    if (projects.length === 0) void fetchProjects()
    if (services.length === 0) void fetchServices()
    if (vendors.length === 0) void fetchVendorsAndSupporters()
  }, [clearError, customers.length, fetchCustomers, projects.length, fetchProjects, services.length, fetchServices, vendors.length, fetchVendorsAndSupporters])

  const selectedCustomer = useMemo(
    () => customers.find((c) => c._id === customerId) ?? null,
    [customers, customerId]
  )

  const handleSelectCustomer = (nextId: string) => {
    setCustomerId(nextId)
    setProjectId('')
    setItemSelections({})
    const found = customers.find((c) => c._id === nextId)
    setProfileForm(found ? fromCustomer(found) : null)
    setLocalError(null)
  }

  const handleTypeChange = (nextType: TicketType) => {
    setType(nextType)
    setItemSelections({})
    setCatalogItems([])
    setHasExistingDomain(false)
    setDomainChoiceSelected(false)
    setDomainBaseName('')
    setDomainDuration(1)
    setDomainKeyword('')
    setProposedProjectName('')
    if (nextType === 'PROJECT_CREATE' || nextType === 'PROFILE_CHANGE') {
      setProjectId('')
    }
    if (nextType === 'PROFILE_CHANGE' && selectedCustomer && !profileForm) {
      setProfileForm(fromCustomer(selectedCustomer))
    }
    if (nextType === 'PROFILE_CHANGE' && !title.trim()) {
      setTitle('Yêu cầu cập nhật thông tin khách hàng')
    }
    setLocalError(null)
  }

  const domainService = useMemo(() => services.find((s) => isDomain(s)) ?? null, [services])
  const otherServices = useMemo(() => services.filter((s) => !isDomain(s)), [services])
  const domainPackageIds = useMemo(
    () => new Set((domainService?.packages ?? []).flatMap((pkg) => (pkg._id ? [pkg._id] : []))),
    [domainService]
  )
  const isDomainPackage = (pkgId: string) => domainPackageIds.has(pkgId)
  const domainEntry = catalogItems.find((entry) => isDomainPackage(entry.packageId))

  const domainPackages = useMemo(() => {
    if (!domainService) return []
    const kw = domainKeyword.trim().toLowerCase()
    return domainService.packages.filter((pkg) => {
      if (!kw) return true
      return (
        resolveVendor(vendors, pkg.vendorId).name.toLowerCase().includes(kw) ||
        pkg.packageName.toLowerCase().includes(kw) ||
        buildPreviewDomainName(domainBaseName, pkg.packageName).toLowerCase().includes(kw)
      )
    })
  }, [domainService, domainKeyword, domainBaseName, vendors])

  const chooseDomainMode = (alreadyHasDomain: boolean) => {
    setHasExistingDomain(alreadyHasDomain)
    setDomainChoiceSelected(true)
    setLocalError(null)
    setDomainBaseName('')
    setDomainKeyword('')
    setProposedProjectName('')
    setCatalogItems((prev) => prev.filter((entry) => !isDomainPackage(entry.packageId)))
  }

  const handleDomainNameChange = (value: string) => {
    if (localError) setLocalError(null)
    if (hasExistingDomain) {
      setProposedProjectName(value)
      return
    }
    setDomainBaseName(value)
    const selectedPkg = domainService?.packages.find((pkg) => pkg._id === domainEntry?.packageId)
    const fullDomain = selectedPkg ? buildPreviewDomainName(value, selectedPkg.packageName) : value
    setProposedProjectName(fullDomain)
    if (domainEntry) {
      setCatalogItems((prev) =>
        prev.map((entry) =>
          entry.packageId === domainEntry.packageId
            ? { ...entry, packageName: fullDomain }
            : entry
        )
      )
    }
  }

  const selectDomainPackage = (pkg: ServicePackage) => {
    if (!domainService || !pkg._id) return
    const base = domainBaseName.trim()
    if (!isValidDomainBaseName(base)) {
      setLocalError(
        'Vui lòng nhập tên website hợp lệ (chỉ gồm chữ không dấu, số và dấu gạch ngang ở giữa) trước khi chọn gói miền.'
      )
      return
    }
    setLocalError(null)
    const fullDomain = buildPreviewDomainName(base, pkg.packageName)
    setProposedProjectName(fullDomain)
    setCatalogItems((prev) => [
      { packageId: pkg._id!, duration: domainDuration, packageName: fullDomain },
      ...prev.filter((entry) => !isDomainPackage(entry.packageId)),
    ])
  }

  const handleDomainDurationChange = (raw: string) => {
    const next = Math.min(120, Math.max(1, Math.floor(Number(raw) || 1)))
    setDomainDuration(next)
    if (domainEntry) {
      setCatalogItems((prev) =>
        prev.map((entry) =>
          entry.packageId === domainEntry.packageId ? { ...entry, duration: next } : entry
        )
      )
    }
  }

  const allCatalogPackages = useMemo(
    () =>
      services.flatMap((svc) =>
        (svc.packages || []).map((pkg) => ({
          serviceName: svc.name,
          packageId: pkg._id || '',
          packageName: pkg.packageName,
          sellingPrice: Number(pkg.sellingPrice || 0),
          vatRate: Number(pkg.vatRate ?? 0),
          unitPeriod: pkg.unitPeriod,
        }))
      ).filter((p) => Boolean(p.packageId)),
    [services]
  )

  const customerOptions = useMemo(
    () =>
      customers.map((c) => ({
        value: c._id,
        label: c.fullName,
        subLabel: c.phone,
        keywords: `${c.email} ${c.username ?? ''}`,
      })),
    [customers]
  )

  const customerProjects = useMemo(() => {
    if (!customerId) return []
    return projects.filter((p) => {
      const cid =
        typeof p.customerId === 'object' && p.customerId !== null ? p.customerId._id : p.customerId
      return String(cid) === String(customerId)
    })
  }, [projects, customerId])

  const selectedProject = useMemo(
    () => customerProjects.find((p) => p._id === projectId) ?? null,
    [customerProjects, projectId]
  )

  const eligibleProjectItems = useMemo(() => {
    if (!selectedProject) return []
    const items = selectedProject.serviceItems || []
    if (type === 'SERVICE_RENEW') return items.filter((i) => i._id && i.status !== 'CANCELLED')
    if (type === 'SERVICE_CANCEL') {
      return cancelAction === 'UNDO_CANCEL'
        ? items.filter(
            (i) => i._id && i.cancelAtEnd && ['ACTIVE', 'EXPIRING_SOON'].includes(i.status || '')
          )
        : items.filter((i) => i._id && i.status !== 'CANCELLED')
    }
    return []
  }, [selectedProject, type, cancelAction])

  const estimatedCatalogTotal = useMemo(() => {
    const pkgMap = new Map(allCatalogPackages.map((p) => [p.packageId, p]))
    const itemsTotal = catalogItems.reduce((sum, entry) => {
      const pkg = pkgMap.get(entry.packageId)
      if (!pkg) return sum
      return sum + Math.round(pkg.sellingPrice * entry.duration * (1 + pkg.vatRate / 100))
    }, 0)
    return (type === 'PROJECT_CREATE' ? Math.max(0, Number(proposedDevFee) || 0) : 0) + itemsTotal
  }, [allCatalogPackages, catalogItems, type, proposedDevFee])

  const activeProfile = profileForm ?? (selectedCustomer ? fromCustomer(selectedCustomer) : null)

  const updateField = <K extends keyof ProfileFormState>(key: K, value: ProfileFormState[K]) => {
    setProfileForm((prev) => ({ ...(prev ?? activeProfile!), [key]: value }))
    setLocalError(null)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLocalError(null)

    if (!customerId || !selectedCustomer) {
      setLocalError('Vui lòng chọn khách hàng.')
      return
    }
    if (!title.trim()) {
      setLocalError('Vui lòng nhập tiêu đề yêu cầu.')
      return
    }

    let changes: Record<string, string> | undefined
    if (type === 'PROFILE_CHANGE') {
      if (!activeProfile) return
      const orig = fromCustomer(selectedCustomer)
      const diff: Record<string, string> = {}
      const commonKeys: Array<keyof ProfileFormState> = [
        'customerType',
        'fullName',
        'phone',
        'email',
        'address',
      ]
      for (const k of commonKeys) {
        if (activeProfile[k].trim() !== orig[k].trim()) {
          diff[k] = activeProfile[k].trim()
        }
      }
      if (activeProfile.customerType === 'individual') {
        if (
          activeProfile.customerType !== orig.customerType ||
          activeProfile.cccd.trim() !== orig.cccd.trim()
        ) {
          diff.cccd = activeProfile.cccd.trim()
        }
      } else {
        for (const k of ['taxCode', 'representativeName', 'representativePhone'] as const) {
          if (
            activeProfile.customerType !== orig.customerType ||
            activeProfile[k].trim() !== orig[k].trim()
          ) {
            diff[k] = activeProfile[k].trim()
          }
        }
      }
      if (Object.keys(diff).length === 0) {
        setLocalError('Vui lòng thay đổi ít nhất một trường thông tin so với hiện tại.')
        return
      }
      changes = diff
    }

    let payload: Record<string, unknown> | undefined
    if (type === 'PROJECT_CREATE') {
      if (!domainChoiceSelected) {
        setLocalError('Vui lòng cho biết khách hàng đã có tên miền sẵn hay chưa.')
        return
      }
      if (hasExistingDomain) {
        if (!isValidFullDomain(proposedProjectName)) {
          setLocalError('Vui lòng nhập tên miền đầy đủ hợp lệ (VD: example.com, shop-abc.vn).')
          return
        }
        payload = {
          hasExistingDomain: true,
          projectName: proposedProjectName.trim(),
          websiteDevFee: Math.max(0, Math.round(Number(proposedDevFee) || 0)),
          items: catalogItems.filter((entry) => !isDomainPackage(entry.packageId)),
        }
      } else {
        if (!isValidDomainBaseName(domainBaseName)) {
          setLocalError(
            'Tên website chỉ được gồm chữ không dấu, số và dấu gạch ngang ở giữa; không có khoảng trắng hay ký tự đặc biệt.'
          )
          return
        }
        if (domainService) {
          if (!domainEntry) {
            setLocalError('Vui lòng chọn một gói tên miền để tiếp tục.')
            return
          }
          if (!isValidFullDomain(proposedProjectName)) {
            setLocalError(
              'Tên miền hoàn chỉnh chưa hợp lệ. Hãy nhập tên website và chọn gói tên miền để ghép đuôi.'
            )
            return
          }
        }
        payload = {
          hasExistingDomain: false,
          domainBaseName: domainBaseName.trim(),
          projectName: proposedProjectName.trim() || domainBaseName.trim(),
          websiteDevFee: Math.max(0, Math.round(Number(proposedDevFee) || 0)),
          items: catalogItems,
        }
      }
    } else if (type === 'SERVICE_ADD') {
      if (!projectId) {
        setLocalError('Vui lòng chọn dự án cần thêm gói dịch vụ.')
        return
      }
      payload = { items: catalogItems }
    } else if (type === 'SERVICE_RENEW') {
      if (!projectId) {
        setLocalError('Vui lòng chọn dự án cần gia hạn gói dịch vụ.')
        return
      }
      const chosen = eligibleProjectItems.flatMap((item) => {
        if (!item._id || !itemSelections[item._id]?.checked) return []
        return [
          {
            itemId: item._id,
            duration: Math.max(1, Math.floor(Number(itemSelections[item._id]?.duration) || 1)),
          },
        ]
      })
      if (chosen.length === 0) {
        setLocalError('Vui lòng chọn ít nhất một gói dịch vụ cần gia hạn.')
        return
      }
      payload = { items: chosen }
    } else if (type === 'SERVICE_CANCEL') {
      if (!projectId) {
        setLocalError('Vui lòng chọn dự án cần hủy / bỏ hủy gói.')
        return
      }
      const chosen = eligibleProjectItems
        .filter((item) => item._id && itemSelections[item._id]?.checked)
        .map((item) => ({ itemId: item._id }))
      if (chosen.length === 0) {
        setLocalError('Vui lòng chọn ít nhất một gói dịch vụ.')
        return
      }
      payload = { action: cancelAction, items: chosen }
    }

    const created = await createTicket({
      type,
      customerId,
      ...(projectId && type !== 'PROJECT_CREATE' && type !== 'PROFILE_CHANGE' ? { projectId } : {}),
      title: title.trim(),
      description: description.trim(),
      ...(changes ? { changes } : {}),
      ...(payload ? { payload } : {}),
    })
    if (created) {
      onCreated?.(created._id)
      onClose()
    }
  }

  const shownError = localError ?? error

  return (
    <FormModal
      title="Tạo ticket hộ khách hàng"
      description="Dùng khi khách hàng liên hệ qua điện thoại / Zalo. Hệ thống ghi nhận bạn là người tạo hộ; người duyệt sẽ là nhân sự khác."
      onClose={onClose}
      maxWidth={type === 'PROJECT_CREATE' || type === 'SERVICE_ADD' ? 'max-w-5xl' : 'max-w-2xl'}
      busy={submitting}
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {shownError && (
          <div role="alert" className="alert-error py-2 text-xs">
            {shownError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Khách hàng *</label>
            <SearchableSelect
              options={customerOptions}
              value={customerId}
              onChange={handleSelectCustomer}
              placeholder="Tìm tên, SĐT, email..."
              emptyOptionLabel="-- Chọn khách hàng --"
            />
          </div>

          <div>
            <label className="label" htmlFor="ticket-type">
              Loại yêu cầu *
            </label>
            <select
              id="ticket-type"
              value={type}
              onChange={(e) => handleTypeChange(e.target.value as TicketType)}
              className="field"
            >
              <option value="OTHER">Hỗ trợ khác</option>
              <option value="PROFILE_CHANGE">Đổi thông tin khách hàng (Admin duyệt)</option>
              <option value="PROJECT_CREATE">Tạo dự án mới (Admin duyệt)</option>
              <option value="SERVICE_ADD">Thêm gói dịch vụ (PM Lead / Admin duyệt)</option>
              <option value="SERVICE_RENEW">Gia hạn gói dịch vụ (PM Lead / Admin duyệt)</option>
              <option value="SERVICE_CANCEL">Hủy / bỏ hủy gói (PM Lead / Admin duyệt)</option>
            </select>
          </div>
        </div>

        {(type === 'OTHER' ||
          type === 'SERVICE_ADD' ||
          type === 'SERVICE_RENEW' ||
          type === 'SERVICE_CANCEL') &&
          customerId && (
            <div>
              <label className="label" htmlFor="ticket-project">
                {type === 'OTHER' ? 'Dự án liên quan (tùy chọn)' : 'Dự án *'}
              </label>
              <select
                id="ticket-project"
                value={projectId}
                required={type !== 'OTHER'}
                onChange={(e) => {
                  setProjectId(e.target.value)
                  setItemSelections({})
                }}
                className="field"
              >
                <option value="">
                  {type === 'OTHER' ? '-- Không gắn dự án cụ thể --' : '-- Chọn dự án --'}
                </option>
                {customerProjects.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.projectName}
                  </option>
                ))}
              </select>
            </div>
          )}

        <div>
          <label className="label" htmlFor="ticket-title">
            Tiêu đề *
          </label>
          <input
            id="ticket-title"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="VD: Khách nhờ cập nhật địa chỉ xuất hóa đơn"
            className="field"
          />
        </div>

        <div>
          <label className="label" htmlFor="ticket-desc">
            Nội dung / ghi chú tiếp nhận
          </label>
          <textarea
            id="ticket-desc"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ghi lại nội dung khách đã trao đổi qua điện thoại / Zalo..."
            className="field"
          />
        </div>

        {(type === 'PROJECT_CREATE' || type === 'SERVICE_ADD') && (
          <div className="space-y-4 rounded-xl border border-line bg-subtle/40 p-4">
            <h3 className="text-xs font-semibold tracking-wider text-fg-soft uppercase">
              {type === 'PROJECT_CREATE' ? 'Thông tin dự án & gói dự kiến' : 'Gói dịch vụ đề xuất thêm'}
            </h3>

            {type === 'PROJECT_CREATE' && (
              <div className="space-y-4">
                <fieldset>
                  <legend className="mb-2 text-xs font-medium text-fg-soft">
                    Khách hàng đã có tên miền chưa? *
                  </legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      aria-pressed={domainChoiceSelected && hasExistingDomain}
                      onClick={() => chooseDomainMode(true)}
                      className={`rounded-lg border p-3 text-left text-sm transition-colors ${
                        domainChoiceSelected && hasExistingDomain
                          ? 'border-success bg-success/10 font-semibold text-success'
                          : 'border-line bg-surface hover:bg-hover/40'
                      }`}
                    >
                      Có sẵn tên miền
                      <span className="mt-1 block text-xs font-normal text-fg-muted">
                        Nhập tên miền đang sử dụng
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={domainChoiceSelected && !hasExistingDomain}
                      onClick={() => chooseDomainMode(false)}
                      className={`rounded-lg border p-3 text-left text-sm transition-colors ${
                        domainChoiceSelected && !hasExistingDomain
                          ? 'border-success bg-success/10 font-semibold text-success'
                          : 'border-line bg-surface hover:bg-hover/40'
                      }`}
                    >
                      Chưa có tên miền
                      <span className="mt-1 block text-xs font-normal text-fg-muted">
                        Chọn tên website và gói tên miền
                      </span>
                    </button>
                  </div>
                </fieldset>

                {domainChoiceSelected && hasExistingDomain && (
                  <div className="rounded-xl border border-line bg-surface/70 p-3.5">
                    <label className="label" htmlFor="ticket-existing-domain">
                      Tên miền hiện có *
                    </label>
                    <input
                      id="ticket-existing-domain"
                      value={proposedProjectName}
                      onChange={(e) => handleDomainNameChange(e.target.value)}
                      placeholder="VD: example.com hoặc shop-abc.vn"
                      className="field"
                    />
                    <p className="mt-1 text-xs text-fg-muted">
                      Định dạng: tên miền có ít nhất một dấu chấm, không có khoảng trắng.
                    </p>
                  </div>
                )}

                {domainChoiceSelected && !hasExistingDomain && (
                  <div className="space-y-3 rounded-xl border border-line bg-surface/70 p-3.5">
                    <div>
                      <label className="label" htmlFor="ticket-domain-base">
                        Tên website mong muốn *
                      </label>
                      <input
                        id="ticket-domain-base"
                        value={domainBaseName}
                        onChange={(e) => handleDomainNameChange(e.target.value)}
                        placeholder="VD: shop-abc"
                        className="field"
                      />
                      <p className="mt-1 text-xs text-fg-muted">
                        Tên website chỉ gồm chữ không dấu, số và dấu gạch ngang ở giữa; không có
                        khoảng trắng hay ký tự đặc biệt.
                      </p>
                      {proposedProjectName && domainEntry && (
                        <p className="mt-1 text-xs font-medium text-success">
                          Tên miền hoàn chỉnh: {proposedProjectName}
                        </p>
                      )}
                    </div>

                    {!domainService ? (
                      <p className="alert-warning py-2 text-xs">
                        Chưa tìm thấy dịch vụ tên miền trong danh mục dịch vụ.
                      </p>
                    ) : (
                      <>
                        <div className="grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
                          <div>
                            <label htmlFor="ticket-domain-duration" className="label">
                              Thời lượng
                            </label>
                            <input
                              id="ticket-domain-duration"
                              type="number"
                              min={1}
                              max={120}
                              value={domainDuration}
                              onChange={(e) => handleDomainDurationChange(e.target.value)}
                              className="field tabular-nums"
                            />
                          </div>
                          <div>
                            <label htmlFor="ticket-domain-search" className="label">
                              Tìm gói tên miền
                            </label>
                            <input
                              id="ticket-domain-search"
                              type="search"
                              value={domainKeyword}
                              onChange={(e) => setDomainKeyword(e.target.value)}
                              placeholder="Tìm theo nhà cung cấp hoặc đuôi miền..."
                              className="field"
                            />
                          </div>
                        </div>

                        {domainPackages.length === 0 ? (
                          <p className="py-4 text-center text-xs text-fg-muted">
                            Không có gói tên miền phù hợp.
                          </p>
                        ) : (
                          <div className="grid max-h-64 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                            {domainPackages.map((pkg, index) => {
                              const selected = Boolean(pkg._id && domainEntry?.packageId === pkg._id)
                              return (
                                <button
                                  key={pkg._id || index}
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() => selectDomainPackage(pkg)}
                                  className={`rounded-lg border bg-subtle/60 p-3 text-left text-xs transition ${
                                    selected
                                      ? 'border-success bg-success/10 ring-1 ring-success/40'
                                      : 'border-line hover:border-warning/60'
                                  }`}
                                >
                                  <span className="font-semibold text-success">
                                    {resolveVendor(vendors, pkg.vendorId).name}
                                  </span>
                                  <div className="mt-2 truncate text-sm font-bold text-fg">
                                    {buildPreviewDomainName(domainBaseName, pkg.packageName)}
                                  </div>
                                  <div className="mt-2 flex justify-between text-fg-muted">
                                    <span>
                                      {formatVND(pkg.sellingPrice)} / {periodLabel(pkg.unitPeriod)}
                                    </span>
                                    <span>{selected ? 'Đã chọn' : 'Chọn gói'}</span>
                                  </div>
                                </button>
                              )
                            })}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                <div className="sm:max-w-xs">
                  <label className="label" htmlFor="ticket-dev-fee">
                    Phí làm web dự kiến (VNĐ)
                  </label>
                  <input
                    id="ticket-dev-fee"
                    type="number"
                    min={0}
                    value={proposedDevFee}
                    onChange={(e) => setProposedDevFee(Math.max(0, Number(e.target.value) || 0))}
                    className="field tabular-nums"
                  />
                </div>
              </div>
            )}

            <div className="space-y-2 border-t border-line pt-3">
              <h4 className="text-xs font-semibold text-fg-soft">
                {type === 'PROJECT_CREATE'
                  ? 'Chọn dịch vụ bổ sung từ danh mục (tùy chọn)'
                  : 'Chọn gói từ danh mục'}
              </h4>
              <PackagePicker
                services={type === 'PROJECT_CREATE' ? otherServices : services}
                vendorNameOf={(vendorId) => resolveVendor(vendors, vendorId).name}
                isAdded={(_serviceId, pkg) =>
                  Boolean(pkg._id && catalogItems.some((item) => item.packageId === pkg._id))
                }
                onAdd={(_service, pkg, options) => {
                  const pkgId = pkg._id
                  if (!pkgId) return
                  setCatalogItems((prev) =>
                    prev.some((item) => item.packageId === pkgId)
                      ? prev
                      : [...prev, { packageId: pkgId, duration: options.duration }]
                  )
                }}
              />
            </div>

            {catalogItems.length > 0 && (
              <div className="space-y-2 border-t border-line pt-3">
                <h4 className="text-xs font-semibold text-fg-soft">
                  Gói đã chọn ({catalogItems.length})
                </h4>
                {catalogItems.map((entry, idx) => {
                  const pkg = allCatalogPackages.find((p) => p.packageId === entry.packageId)
                  if (!pkg) return null
                  const locked = type === 'PROJECT_CREATE' && isDomainPackage(entry.packageId)
                  const displayName = entry.packageName || pkg.packageName
                  return (
                    <div
                      key={`${entry.packageId}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs"
                    >
                      <span className="min-w-0 flex-1 font-medium text-fg">
                        {pkg.serviceName} · {displayName}
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          max={120}
                          value={entry.duration}
                          onChange={(e) => {
                            const val = Math.min(
                              120,
                              Math.max(1, Math.floor(Number(e.target.value) || 1))
                            )
                            if (locked) setDomainDuration(val)
                            setCatalogItems((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, duration: val } : row))
                            )
                          }}
                          className="field w-16 px-2 py-1 tabular-nums"
                        />
                        <span className="text-fg-muted">{periodLabel(pkg.unitPeriod)}</span>
                        {locked ? (
                          <span className="rounded bg-success/10 px-1.5 py-0.5 text-[11px] font-medium text-success">
                            Bắt buộc
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setCatalogItems((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-danger hover:opacity-80"
                            aria-label="Xóa dòng"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            <div className="flex items-center justify-between border-t border-line pt-2 text-xs">
              <span className="text-fg-muted">
                Giá chỉ là tạm tính; giá chính thức lấy từ danh mục khi thực hiện.
              </span>
              <strong className="text-sm text-success tabular-nums">
                Tạm tính: {formatVND(estimatedCatalogTotal)}
              </strong>
            </div>
          </div>
        )}

        {(type === 'SERVICE_RENEW' || type === 'SERVICE_CANCEL') && selectedProject && (
          <div className="space-y-3 rounded-xl border border-line bg-subtle/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold tracking-wider text-fg-soft uppercase">
                {type === 'SERVICE_RENEW' ? 'Chọn gói cần gia hạn' : 'Chọn gói cần xử lý hủy'}
              </h3>
              {type === 'SERVICE_CANCEL' && (
                <select
                  value={cancelAction}
                  onChange={(e) => {
                    setCancelAction(e.target.value as 'CANCEL' | 'UNDO_CANCEL')
                    setItemSelections({})
                  }}
                  className="field w-auto px-2.5 py-1 text-xs"
                >
                  <option value="CANCEL">Yêu cầu hủy gói</option>
                  <option value="UNDO_CANCEL">Rút yêu cầu hủy gói</option>
                </select>
              )}
            </div>

            {eligibleProjectItems.length === 0 ? (
              <p className="text-xs text-fg-muted">Không có gói dịch vụ phù hợp trong dự án này.</p>
            ) : (
              <div className="space-y-2">
                {eligibleProjectItems.map((item) => {
                  if (!item._id) return null
                  const sel = itemSelections[item._id] ?? { checked: false, duration: 1 }
                  return (
                    <div
                      key={item._id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs"
                    >
                      <label className="flex cursor-pointer items-center gap-2 font-medium text-fg">
                        <input
                          type="checkbox"
                          checked={sel.checked}
                          onChange={(e) =>
                            setItemSelections((prev) => ({
                              ...prev,
                              [item._id!]: { ...sel, checked: e.target.checked },
                            }))
                          }
                        />
                        <span>{item.packageName}</span>
                      </label>
                      {type === 'SERVICE_RENEW' && sel.checked && (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={1}
                            max={120}
                            value={sel.duration}
                            onChange={(e) =>
                              setItemSelections((prev) => ({
                                ...prev,
                                [item._id!]: {
                                  ...sel,
                                  duration: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                                },
                              }))
                            }
                            className="field w-16 px-2 py-1"
                          />
                          <span className="text-fg-muted">{periodLabel(item.durationUnit)}</span>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {type === 'PROFILE_CHANGE' && activeProfile && (
          <div className="space-y-3 rounded-xl border border-line bg-subtle/40 p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-soft">
                Thông tin khách hàng đề xuất thay đổi
              </h3>
              <span className="text-[11px] text-fg-muted">
                Không thể đổi người phụ trách tại đây
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label">Loại khách hàng</label>
                <select
                  value={activeProfile.customerType}
                  onChange={(e) =>
                    updateField('customerType', e.target.value as CustomerType)
                  }
                  className="field"
                >
                  <option value="individual">Cá nhân</option>
                  <option value="business">Doanh nghiệp</option>
                </select>
              </div>
              <div>
                <label className="label">
                  {activeProfile.customerType === 'business' ? 'Tên doanh nghiệp' : 'Họ và tên'}
                </label>
                <input
                  value={activeProfile.fullName}
                  onChange={(e) => updateField('fullName', e.target.value)}
                  className="field"
                />
              </div>
              <div>
                <label className="label">Số điện thoại</label>
                <input
                  value={activeProfile.phone}
                  onChange={(e) => updateField('phone', e.target.value)}
                  className="field"
                />
              </div>
              <div>
                <label className="label">Email</label>
                <input
                  type="email"
                  value={activeProfile.email}
                  onChange={(e) => updateField('email', e.target.value)}
                  className="field"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label">Địa chỉ</label>
                <input
                  value={activeProfile.address}
                  onChange={(e) => updateField('address', e.target.value)}
                  className="field"
                />
              </div>

              {activeProfile.customerType === 'individual' ? (
                <div>
                  <label className="label">Số CCCD (12 chữ số)</label>
                  <input
                    value={activeProfile.cccd}
                    onChange={(e) => updateField('cccd', e.target.value)}
                    className="field"
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label className="label">Mã số thuế</label>
                    <input
                      value={activeProfile.taxCode}
                      onChange={(e) => updateField('taxCode', e.target.value)}
                      className="field"
                    />
                  </div>
                  <div>
                    <label className="label">Người đại diện</label>
                    <input
                      value={activeProfile.representativeName}
                      onChange={(e) => updateField('representativeName', e.target.value)}
                      className="field"
                    />
                  </div>
                  <div>
                    <label className="label">SĐT người đại diện</label>
                    <input
                      value={activeProfile.representativePhone}
                      onChange={(e) => updateField('representativePhone', e.target.value)}
                      className="field"
                    />
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="gap-1.5 btn btn-ghost text-sm"
          >
            <IconX className="size-4 shrink-0" aria-hidden />
            <span>Hủy</span>
          </button>
          <button type="submit" disabled={submitting} className="gap-1.5 btn btn-primary text-sm">
            <IconPlus className="size-4 shrink-0" aria-hidden />
            <span>{submitting ? 'Đang tạo...' : 'Tạo ticket'}</span>
          </button>
        </div>
      </form>
    </FormModal>
  )
}
