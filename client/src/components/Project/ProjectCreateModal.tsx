import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useAuthStore } from '../../stores/useAuthStore'
import { useCustomerStore } from '../../stores/useCustomerStore'
import { useStaffStore } from '../../stores/useStaffStore'
import { useServiceStore } from '../../stores/useServiceStore'
import { useVendorStore } from '../../stores/useVendorStore'
import { useProjectStore } from '../../stores/useProjectStore'
import type { Project, ProjectServiceItem } from '../../types/project'
import type { ServiceCatalog, ServicePackage } from '../../types/service'
import { projectCreateSchema } from '../../schemas/forms'
import type { z } from 'zod'

type ProjectCreateValues = z.infer<typeof projectCreateSchema>

type ProjectStatus = Project['status']
type Period = ServicePackage['unitPeriod']

interface Props {
  onClose: () => void
}

interface DraftItem {
  uid: string
  serviceId: string
  serviceName: string
  vendorId: string
  vendorName: string
  packageId: string | null
  packageName: string
  duration: number
  durationUnit: Period
  costPrice: number
  sellingPrice: number
  vatRate: number
  startDate: string // yyyy-MM-dd
}

const formatVND = (val = 0) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val)

const periodLabel = (p: Period) => (p === 'MONTH' ? 'tháng' : 'năm')

const calcLine = (i: DraftItem) => {
  const selling = i.sellingPrice * i.duration
  const vat = (selling * i.vatRate) / 100
  return { selling, vat }
}

const isDomainService = (service?: ServiceCatalog) => {
  if (!service?.name) return false
  const normalized = service.name.toLowerCase()
  return normalized.includes('miền') || normalized.includes('domain')
}

// Trích đuôi miền (ví dụ ".com", ".net", ".com.vn") từ tên gói gốc
const extractDomainTld = (packageName: string) => {
  const trimmed = packageName.trim()
  const dotMatch = trimmed.match(/(\.[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)$/)
  if (dotMatch) {
    return dotMatch[1].toLowerCase()
  }
  const cleaned = trimmed.replace(/^tên\s*miền\s*/i, '').trim()
  if (!cleaned) return '.com'
  return cleaned.startsWith('.') ? cleaned.toLowerCase() : `.${cleaned.toLowerCase()}`
}

const buildPreviewDomainName = (rawBase: string, packageName: string) => {
  const base = rawBase.trim().replace(/\s+/g, '') || 'TenMien'
  const tld = extractDomainTld(packageName)
  return `${base}${tld}`
}

// Tên miền đầy đủ bắt buộc có dấu chấm và đuôi TLD hợp lệ
const isValidFullDomain = (value: string) =>
  /^(?!-)[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$/.test(value.trim())

// Tên gốc khi thuê miền: chỉ cho phép chữ, số và dấu gạch ngang
const isValidDomainBaseName = (value: string) =>
  /^[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*$/.test(value.trim())

function ProjectCreateModalBody({ onClose }: Props) {
  const { customers } = useCustomerStore()
  const { services } = useServiceStore()
  const { vendors } = useVendorStore()
  const { createProject, loading } = useProjectStore()
  const nextUidRef = useRef(1)

  // Admin chọn PM phụ trách; PM tạo dự án thì backend tự gán chính PM đó làm lead
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin')
  const { staffAccounts, fetchStaffAccounts } = useStaffStore()
  const [leadId, setLeadId] = useState('')
  const pmOptions = useMemo(
    () => staffAccounts.filter((account) => account.role === 'pm' && account.isActive),
    [staffAccounts]
  )
  useEffect(() => {
    if (isAdmin) void fetchStaffAccounts()
  }, [isAdmin, fetchStaffAccounts])

  const resolveVendor = (vendorId: ServicePackage['vendorId']) => {
    if (typeof vendorId === 'object' && vendorId !== null) {
      return { id: vendorId._id, name: vendorId.name }
    }
    const found = vendors.find((v) => v._id === vendorId)
    return { id: String(vendorId || ''), name: found ? found.name : 'Không xác định' }
  }

  // true = Khách đã có tên miền sẵn; false = Thuê tên miền bên mình
  const [hasExistingDomain, setHasExistingDomain] = useState(false)
  const [domainChoiceSelected, setDomainChoiceSelected] = useState(false)
  const [step, setStep] = useState(1)
  const [formError, setFormError] = useState('')

  const [customerId, setCustomerId] = useState('')
  const [domainBaseName, setDomainBaseName] = useState('')
  const [projectName, setProjectName] = useState('')
  const status: ProjectStatus = 'ACTIVE'
  const [websiteDevFee, setWebsiteDevFee] = useState(0)
  const [websiteDevCost, setWebsiteDevCost] = useState(0)
  const [discount, setDiscount] = useState(0)

  // State riêng cho khu chọn gói tên miền khi thuê miền bên mình
  const domainService = useMemo(
    () => services.find((s) => isDomainService(s)) || null,
    [services]
  )
  const [domainDuration, setDomainDuration] = useState(1)
  const [domainStartDate, setDomainStartDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  )
  const [domainKeyword, setDomainKeyword] = useState('')

  // State cho khu chọn các dịch vụ khác
  const [selectedServiceId, setSelectedServiceId] = useState('')
  const [period, setPeriod] = useState<Period>('YEAR')
  const [duration, setDuration] = useState(1)
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [keyword, setKeyword] = useState('')

  const [items, setItems] = useState<DraftItem[]>([])
  const { register, handleSubmit, setValue } = useForm<ProjectCreateValues>({
    resolver: zodResolver(projectCreateSchema),
    defaultValues: {
      customerId,
      projectName,
      domainBaseName,
      domainDuration,
      domainStartDate,
      domainKeyword,
      selectedServiceId,
      period,
      duration,
      startDate,
      keyword,
      websiteDevFee,
      websiteDevCost,
      discount,
      items,
    },
  })

  const otherServices = useMemo(() => services.filter((s) => !isDomainService(s)), [services])

  const currentService = otherServices.find((s) => s._id === selectedServiceId)

  const filteredDomainPackages = useMemo(() => {
    if (!domainService) return []
    const kw = domainKeyword.trim().toLowerCase()
    return domainService.packages.filter((pkg) => {
      if (!kw) return true
      const vendorName = resolveVendor(pkg.vendorId).name.toLowerCase()
      const previewName = buildPreviewDomainName(domainBaseName, pkg.packageName).toLowerCase()
      return (
        vendorName.includes(kw) ||
        pkg.packageName.toLowerCase().includes(kw) ||
        previewName.includes(kw)
      )
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [domainService, domainKeyword, vendors, domainBaseName])

  const filteredPackages = useMemo(() => {
    if (!currentService) return []
    const kw = keyword.trim().toLowerCase()
    return currentService.packages.filter((pkg) => {
      if (pkg.unitPeriod !== period) return false
      if (!kw) return true
      const vendorName = resolveVendor(pkg.vendorId).name.toLowerCase()
      return vendorName.includes(kw) || pkg.packageName.toLowerCase().includes(kw)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentService, period, keyword, vendors])

  const isSelectedDomainPkg = (pkg: ServicePackage) => {
    if (!pkg._id || !domainService) return false
    return items.some(
      (i) => i.serviceId === domainService._id && i.packageId === pkg._id
    )
  }

  const isAdded = (pkg: ServicePackage) => {
    if (!pkg._id || !currentService) return false
    return items.some((i) => i.serviceId === currentService._id && i.packageId === pkg._id)
  }

  const handleDomainModeChange = (alreadyHasDomain: boolean) => {
    setHasExistingDomain(alreadyHasDomain)
    setDomainChoiceSelected(true)
    setFormError('')
    setDomainBaseName('')
    setProjectName('')
    setItems((prev) =>
      prev.filter((it) => !isDomainService(services.find((s) => s._id === it.serviceId)))
    )
  }

  const handleProjectNameInputChange = (value: string) => {
    if (!hasExistingDomain) {
      setDomainBaseName(value)
      const selectedDomainItem = items.find(
        (item) => domainService?._id === item.serviceId && item.packageId
      )
      const selectedPackage = domainService?.packages.find(
        (pkg) => pkg._id === selectedDomainItem?.packageId
      )
      const fullDomain = selectedPackage
        ? buildPreviewDomainName(value, selectedPackage.packageName)
        : value
      setProjectName(fullDomain)
      setValue('projectName', fullDomain)
      if (selectedDomainItem) {
        setItems((prev) =>
          prev.map((item) =>
            item.uid === selectedDomainItem.uid ? { ...item, packageName: fullDomain } : item
          )
        )
      }
    } else {
      setProjectName(value)
      setValue('projectName', value)
    }
    if (formError) setFormError('')
  }

  const handleSelectDomainPackage = (pkg: ServicePackage) => {
    if (!domainService) return
    setFormError('')

    const trimmedBase = domainBaseName.trim()
    if (!trimmedBase || !isValidDomainBaseName(trimmedBase)) {
      setFormError(
        'Vui lòng nhập tên miền cơ bản hợp lệ (chỉ gồm chữ, số và dấu gạch ngang, không ký tự đặc biệt) trước khi chọn gói miền.'
      )
      return
    }

    const vendor = resolveVendor(pkg.vendorId)
    const uid = `draft-${nextUidRef.current++}`
    const fullDomain = buildPreviewDomainName(trimmedBase, pkg.packageName)
    setProjectName(fullDomain)
    setValue('projectName', fullDomain)

    // Chỉ giữ 1 gói miền duy nhất; click miền khác sẽ thay thế gói miền cũ
    setItems((prev) => [
      ...prev.filter(
        (existing) => !isDomainService(services.find((s) => s._id === existing.serviceId))
      ),
      {
        uid,
        serviceId: domainService._id,
        serviceName: domainService.name,
        vendorId: vendor.id,
        vendorName: vendor.name,
        packageId: pkg._id || null,
        packageName: fullDomain,
        duration: domainDuration,
        durationUnit: pkg.unitPeriod,
        costPrice: pkg.costPrice,
        sellingPrice: pkg.sellingPrice,
        vatRate: pkg.vatRate,
        startDate: domainStartDate,
      },
    ])
  }

  const handleAddOtherItem = (pkg: ServicePackage) => {
    if (!currentService || isAdded(pkg)) return
    setFormError('')

    const vendor = resolveVendor(pkg.vendorId)
    const uid = `draft-${nextUidRef.current++}`

    setItems((prev) => [
      ...prev,
      {
        uid,
        serviceId: currentService._id,
        serviceName: currentService.name,
        vendorId: vendor.id,
        vendorName: vendor.name,
        packageId: pkg._id || null,
        packageName: pkg.packageName,
        duration,
        durationUnit: pkg.unitPeriod,
        costPrice: pkg.costPrice,
        sellingPrice: pkg.sellingPrice,
        vatRate: pkg.vatRate,
        startDate,
      },
    ])
  }

  const updateItem = (uid: string, patch: Partial<DraftItem>) =>
    setItems((prev) => prev.map((i) => (i.uid === uid ? { ...i, ...patch } : i)))

  const totals = useMemo(() => {
    const lines = items.map(calcLine)
    const serviceTotal = lines.reduce((s, l) => s + l.selling, 0)
    const vatTotal = lines.reduce((s, l) => s + l.vat, 0)
    const costTotal = items.reduce((sum, item) => sum + item.costPrice * item.duration, 0)
    const invoiceTotal = websiteDevFee + serviceTotal + vatTotal
    const appliedDiscount = Math.min(Math.max(discount, 0), invoiceTotal)
    const discountExVat =
      invoiceTotal > 0 ? (appliedDiscount * (websiteDevFee + serviceTotal)) / invoiceTotal : 0
    const discountVat = appliedDiscount - discountExVat
    const vatAfterDiscount = vatTotal - discountVat
    const grand = Math.max(0, invoiceTotal - appliedDiscount)
    const profit =
      websiteDevFee - websiteDevCost + (serviceTotal - costTotal) - discountExVat
    return {
      serviceTotal,
      vatTotal: vatAfterDiscount,
      discountExVat,
      discountVat,
      invoiceTotal,
      grand,
      profit,
    }
  }, [items, websiteDevFee, websiteDevCost, discount])

  const hasDomainPackageSelected = useMemo(
    () =>
      items.some((it) => isDomainService(services.find((s) => s._id === it.serviceId))),
    [items, services]
  )

  const submitProject = async () => {
    setFormError('')

    if (step !== 4) {
      setFormError('Vui lòng hoàn tất các bước trước khi xác nhận tạo dự án.')
      return
    }

    if (discount < 0 || discount > totals.invoiceTotal) {
      setFormError('Giảm giá phải từ 0 và không được lớn hơn tổng hóa đơn.')
      return
    }

    const trimmedName = projectName.trim()

    if (!customerId) return
    if (isAdmin && !leadId) {
      setFormError('Vui lòng chọn PM phụ trách dự án.')
      return
    }

    if (hasExistingDomain) {
      if (!isValidFullDomain(trimmedName)) {
        setFormError(
          'Khách đã có tên miền: vui lòng nhập tên miền đầy đủ có đuôi hợp lệ (VD: example.com, shop-abc.vn).'
        )
        return
      }
    } else {
      if (!hasDomainPackageSelected) {
        setFormError(
          'Thuê tên miền bên mình: bạn bắt buộc phải chọn 1 gói tên miền trước khi lưu dự án.'
        )
        return
      }
      if (!isValidFullDomain(trimmedName)) {
        setFormError(
          'Tên dự án theo tên miền chưa hợp lệ. Hãy nhập tên và chọn gói tên miền để ghép đuôi.'
        )
        return
      }
    }

    const serviceItems: ProjectServiceItem[] = items.map((i) => ({
      serviceId: i.serviceId,
      vendorId: i.vendorId,
      packageId: i.packageId,
      packageName: i.packageName,
      duration: i.duration,
      durationUnit: i.durationUnit,
      costPrice: i.costPrice,
      sellingPrice: i.sellingPrice,
      vatRate: i.vatRate,
      startDate: new Date(i.startDate).toISOString(),
    }))

    const created = await createProject({
      customerId,
      ...(isAdmin ? { leadId } : {}),
      projectName: trimmedName,
      websiteDevFee,
      websiteDevCost,
      discount,
      status,
      serviceItems,
    })
    if (created) onClose()
    else setFormError(useProjectStore.getState().error || 'Không thể tạo dự án')
  }

  const goToNextStep = () => {
    setFormError('')
    if (step === 1) {
      if (!customerId) {
        setFormError('Vui lòng chọn khách hàng trước khi tiếp tục.')
        return
      }
      if (isAdmin && !leadId) {
        setFormError('Vui lòng chọn PM phụ trách dự án.')
        return
      }
      if (!domainChoiceSelected) {
        setFormError('Vui lòng cho biết khách hàng đã có tên miền hay chưa.')
        return
      }
    }

    if (step === 2) {
      if (hasExistingDomain && !isValidFullDomain(projectName.trim())) {
        setFormError('Vui lòng nhập tên miền đầy đủ hợp lệ (VD: example.com, shop-abc.vn).')
        return
      }
      if (!hasExistingDomain) {
        if (!isValidDomainBaseName(domainBaseName)) {
          setFormError('Tên website chỉ được gồm chữ, số và dấu gạch ngang ở giữa; không có khoảng trắng hay ký tự đặc biệt.')
          return
        }
        if (!hasDomainPackageSelected) {
          setFormError('Vui lòng chọn một gói tên miền để tiếp tục.')
          return
        }
      }
    }

    if (step === 3 && items.some((item) => !item.startDate)) {
      setFormError('Vui lòng chọn ngày bắt đầu cho từng dịch vụ đã chọn.')
      return
    }

    setStep((current) => Math.min(4, current + 1))
  }

  return (
    <div className="modal-backdrop fixed inset-0 z-20 flex items-center justify-center bg-ink-950/70 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-modal-title"
        className="modal-panel max-h-[90vh] w-full max-w-6xl overflow-y-auto rounded-2xl border border-ink-700 bg-ink-800 p-6 shadow-2xl shadow-black/40"
      >
        <div className="mb-4 flex items-center justify-between border-b pb-3">
          <h3 id="project-modal-title" className="text-lg font-semibold tracking-tight text-mist-100">
            Tạo Dự Án Mới
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-sm text-mist-400 transition-colors hover:text-mist-100"
          >
            ✕ Đóng
          </button>
        </div>

        <form onSubmit={handleSubmit(submitProject)} className="space-y-4">
          {formError && (
            <div role="alert" className="alert-error">
              {formError}
            </div>
          )}

          <>
              <div className="grid grid-cols-4 gap-2">
                {['Khách hàng & tên miền', 'Tên miền website', 'Dịch vụ', 'Xác nhận'].map(
                  (label, index) => {
                    const stepNumber = index + 1
                    const active = step === stepNumber
                    const complete = step > stepNumber
                    return (
                      <div
                        key={label}
                        className={`rounded-lg border px-2 py-2 text-center text-xs sm:px-3 ${
                          active
                            ? 'border-rev bg-rev/10 font-semibold text-rev'
                            : complete
                              ? 'border-profit/30 bg-profit/10 text-profit'
                              : 'border-ink-700 text-mist-400'
                        }`}
                      >
                        <span className="mr-1 font-bold">{stepNumber}.</span>
                        {label}
                      </div>
                    )
                  }
                )}
              </div>

              {step === 1 && (
                <section className="space-y-4 rounded-lg border p-4">
                  <div>
                    <h4 className="text-sm font-semibold text-mist-100">Thông tin khách hàng</h4>
                    <p className="mt-1 text-xs text-mist-400">
                      Chọn khách hàng và cho biết tình trạng tên miền để thiết lập bước tiếp theo.
                    </p>
                  </div>
                  <div>
                    <label className="label">
                      Khách hàng
                    </label>
                    <select
                      required
                      value={customerId}
                      {...register('customerId', {
                        onChange: (event) => setCustomerId(event.target.value),
                      })}
                      className="field"
                    >
                      <option value="">-- Chọn khách hàng --</option>
                      {customers.map((c) => (
                        <option key={c._id} value={c._id}>
                          {c.fullName}
                        </option>
                      ))}
                    </select>
                  </div>
                  {isAdmin && (
                    <div>
                      <label className="label">PM phụ trách dự án</label>
                      <select
                        required
                        value={leadId}
                        onChange={(event) => setLeadId(event.target.value)}
                        className="field"
                      >
                        <option value="">-- Chọn PM phụ trách --</option>
                        {pmOptions.map((pm) => (
                          <option key={pm._id} value={pm._id}>
                            {pm.displayName}
                          </option>
                        ))}
                      </select>
                      <p className="mt-1 text-xs text-mist-400">
                        PM này sẽ thấy và quản lý dự án, đồng thời mời được thành viên.
                      </p>
                      {pmOptions.length === 0 && (
                        <p className="mt-1 text-xs text-warning">
                          Chưa có PM nào đang hoạt động. Hãy tạo tài khoản PM trước.
                        </p>
                      )}
                    </div>
                  )}
                  <fieldset>
                    <legend className="mb-2 text-xs font-medium text-mist-300">
                      Khách hàng đã có tên miền chưa?
                    </legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => handleDomainModeChange(true)}
                        className={`rounded-lg border p-3 text-left text-sm ${
                          domainChoiceSelected && hasExistingDomain
                            ? 'border-rev bg-rev/10 font-semibold text-rev'
                            : 'border-ink-700 hover:bg-ink-700/40'
                        }`}
                      >
                        Có sẵn tên miền
                        <span className="mt-1 block text-xs font-normal text-mist-400">
                          Nhập tên miền đang sử dụng
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDomainModeChange(false)}
                        className={`rounded-lg border p-3 text-left text-sm ${
                          domainChoiceSelected && !hasExistingDomain
                            ? 'border-rev bg-rev/10 font-semibold text-rev'
                            : 'border-ink-700 hover:bg-ink-700/40'
                        }`}
                      >
                        Chưa có tên miền
                        <span className="mt-1 block text-xs font-normal text-mist-400">
                          Chọn tên website và gói tên miền
                        </span>
                      </button>
                    </div>
                  </fieldset>
                </section>
              )}

              {step === 2 && (
                <section className="space-y-4 rounded-lg border p-4">
                  {hasExistingDomain ? (
                    <>
                      <div>
                        <h4 className="text-sm font-semibold text-mist-100">Tên miền hiện có</h4>
                        <p className="mt-1 text-xs text-mist-400">
                          Nhập tên miền đầy đủ, bao gồm đuôi miền.
                        </p>
                      </div>
                      <div>
                        <label className="label">
                          Tên miền
                        </label>
                        <input
                          required
                          value={projectName}
                          {...register('projectName', {
                            onChange: (event) => handleProjectNameInputChange(event.target.value),
                          })}
                          placeholder="VD: example.com hoặc shop-abc.vn"
                          className="field"
                        />
                        <p className="mt-1 text-xs text-mist-400">
                          Định dạng: tên miền có ít nhất một dấu chấm, không có khoảng trắng.
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <h4 className="text-sm font-semibold text-mist-100">Tên website và tên miền</h4>
                        <p className="mt-1 text-xs text-mist-400">
                          Tên website chỉ gồm chữ không dấu, số và dấu gạch ngang ở giữa; không dùng khoảng trắng hay ký tự đặc biệt.
                        </p>
                      </div>
                      <div>
                        <label className="label">
                          Tên website mong muốn
                        </label>
                        <input
                          required
                          value={domainBaseName}
                          {...register('domainBaseName', {
                            onChange: (event) => handleProjectNameInputChange(event.target.value),
                          })}
                          placeholder="VD: shop-abc"
                          pattern="[a-zA-Z0-9]+(-[a-zA-Z0-9]+)*"
                          className="field"
                        />
                        {projectName && hasDomainPackageSelected && (
                          <p className="mt-1 text-xs text-rev">
                            Tên miền hoàn chỉnh: {projectName}
                          </p>
                        )}
                      </div>
                      {!domainService ? (
                        <p className="alert-warning rounded p-3 text-xs">
                          Chưa tìm thấy dịch vụ tên miền trong danh mục dịch vụ.
                        </p>
                      ) : (
                        <>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                              <label className="label">
                                Thời lượng
                              </label>
                              <input
                                type="number"
                                min={1}
                                value={domainDuration}
                                {...register('domainDuration', {
                                  valueAsNumber: true,
                                  onChange: (event) =>
                                    setDomainDuration(Math.max(1, Number(event.target.value))),
                                })}
                                className="field"
                              />
                            </div>
                            <div>
                              <label className="label">
                                Ngày bắt đầu
                              </label>
                              <input
                                type="date"
                                value={domainStartDate}
                                {...register('domainStartDate', {
                                  onChange: (event) => setDomainStartDate(event.target.value),
                                })}
                                className="field"
                              />
                            </div>
                          </div>
                          <input
                            value={domainKeyword}
                            {...register('domainKeyword', {
                              onChange: (event) => setDomainKeyword(event.target.value),
                            })}
                            placeholder="Tìm theo nhà cung cấp hoặc đuôi miền..."
                            className="field"
                          />
                          {filteredDomainPackages.length === 0 ? (
                            <p className="py-4 text-center text-xs text-mist-400">
                              Không có gói tên miền phù hợp.
                            </p>
                          ) : (
                            <div className="grid max-h-72 gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
                              {filteredDomainPackages.map((pkg, index) => {
                                const selected = isSelectedDomainPkg(pkg)
                                return (
                                  <button
                                    key={pkg._id || index}
                                    type="button"
                                    onClick={() => handleSelectDomainPackage(pkg)}
                                    className={`rounded-lg border bg-ink-900/60 p-3 text-left text-xs ${
                                      selected
                                        ? 'border-rev bg-rev/10 ring-1 ring-rev/40'
                                        : 'hover:border-warning/60'
                                    }`}
                                  >
                                    <span className="font-semibold text-rev">
                                      {resolveVendor(pkg.vendorId).name}
                                    </span>
                                    <div className="mt-2 truncate text-sm font-bold text-mist-100">
                                      {buildPreviewDomainName(domainBaseName, pkg.packageName)}
                                    </div>
                                    <div className="mt-2 flex justify-between text-mist-400">
                                      <span>{formatVND(pkg.sellingPrice)} / {periodLabel(pkg.unitPeriod)}</span>
                                      <span>{selected ? 'Đã chọn' : 'Chọn gói'}</span>
                                    </div>
                                  </button>
                                )
                              })}
                            </div>
                          )}
                        </>
                      )}
                    </>
                  )}
                </section>
              )}

              {step === 3 && (
                <section className="space-y-4">
                  <div>
                    <h4 className="text-sm font-semibold text-mist-100">Chọn dịch vụ bổ sung</h4>
                    <p className="mt-1 text-xs text-mist-400">
                      Chọn gói cần thêm cho dự án. Bạn có thể bỏ qua bước này.
                    </p>
                  </div>
                  <div className="flex gap-2 overflow-x-auto border-b">
                    {otherServices.map((service) => (
                      <button
                        key={service._id}
                        type="button"
                        onClick={() => {
                          setSelectedServiceId(service._id)
                          setKeyword('')
                        }}
                        className={`shrink-0 border-b-2 px-3 py-2 text-sm ${
                          selectedServiceId === service._id
                            ? 'border-rev font-semibold text-rev'
                            : 'border-transparent text-mist-300 hover:text-mist-100'
                        }`}
                      >
                        {service.name}
                      </button>
                    ))}
                    {otherServices.length === 0 && (
                      <p className="py-2 text-xs text-mist-400">
                        Chưa có dịch vụ bổ sung trong danh mục.
                      </p>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="label">Lọc theo chu kỳ</label>
                      <div className="grid grid-cols-2 gap-1 rounded border bg-ink-900/60 p-1">
                        {(['MONTH', 'YEAR'] as const).map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setPeriod(p)}
                            className={`rounded px-2 py-1 text-sm ${
                              period === p
                                ? 'bg-rev font-medium text-primary-foreground'
                                : 'text-mist-300 hover:bg-ink-700'
                            }`}
                          >
                            {p === 'MONTH' ? 'Tháng' : 'Năm'}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="label">
                        Thời lượng mặc định ({periodLabel(period)})
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={duration}
                        {...register('duration', {
                          valueAsNumber: true,
                          onChange: (event) =>
                            setDuration(Math.max(1, Number(event.target.value))),
                        })}
                        className="field"
                      />
                    </div>
                    <div>
                      <label className="label">Ngày bắt đầu</label>
                      <input
                        type="date"
                        value={startDate}
                        {...register('startDate', {
                          onChange: (event) => setStartDate(event.target.value),
                        })}
                        className="field"
                      />
                    </div>
                  </div>
                  <input
                    value={keyword}
                    {...register('keyword', {
                      onChange: (event) => setKeyword(event.target.value),
                    })}
                    placeholder="Tìm theo nhà cung cấp hoặc tên gói..."
                    className="field"
                  />
                  <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
                    <div className="max-h-96 space-y-2 overflow-y-auto">
                      {!currentService ? (
                        <p className="py-8 text-center text-xs text-mist-400">Chọn một tab dịch vụ để xem các gói.</p>
                      ) : filteredPackages.length === 0 ? (
                        <p className="py-8 text-center text-xs text-mist-400">
                          Không có gói theo {periodLabel(period)} phù hợp.
                        </p>
                      ) : (
                        filteredPackages.map((pkg, index) => {
                          const added = isAdded(pkg)
                          return (
                            <button
                              key={pkg._id || index}
                              type="button"
                              disabled={added}
                              onClick={() => handleAddOtherItem(pkg)}
                              className={`w-full rounded-lg border bg-ink-900/60 p-3 text-left text-xs ${
                                added ? 'border-profit/40 bg-profit/10' : 'hover:border-warning/60'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-rev">{resolveVendor(pkg.vendorId).name}</span>
                                <span className={added ? 'text-profit' : 'text-rev'}>
                                  {added ? 'Đã thêm' : 'Thêm gói'}
                                </span>
                              </div>
                              <div className="mt-1 font-bold text-mist-100">{pkg.packageName}</div>
                              <div className="mt-2 flex justify-between text-mist-400">
                                <span>Giá / {periodLabel(pkg.unitPeriod)}</span>
                                <span className="font-semibold text-mist-100">{formatVND(pkg.sellingPrice)}</span>
                              </div>
                            </button>
                          )
                        })
                      )}
                    </div>
                    <aside className="rounded-xl border border-ink-600/80 bg-ink-800/90 p-4 shadow-lg shadow-black/25">
                      <div className="mb-3 flex items-center justify-between border-b border-ink-700/80 pb-2.5">
                        <h5 className="text-sm font-semibold text-mist-100">
                          Gói đã chọn ({items.length})
                        </h5>
                        {items.length > 0 && (
                          <span className="text-xs font-medium text-rev">
                            {formatVND(items.reduce((sum, item) => sum + calcLine(item).selling, 0))}
                          </span>
                        )}
                      </div>

                      {items.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-ink-700 bg-ink-950/50 px-3 py-6 text-center text-xs text-mist-400">
                          Chưa chọn gói bổ sung nào.
                        </p>
                      ) : (
                        <div className="max-h-96 space-y-3 overflow-y-auto pr-1">
                          {items.map((item) => {
                            const isRequiredDomain = isDomainService(
                              services.find((service) => service._id === item.serviceId)
                            )
                            const line = calcLine(item)

                            return (
                              <div
                                key={item.uid}
                                className="space-y-2.5 rounded-lg border border-ink-700/90 bg-ink-950/75 p-3 text-xs"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <span className="inline-block rounded bg-ink-800 px-1.5 py-0.5 text-[11px] font-medium text-mist-300">
                                      {item.serviceName}
                                    </span>
                                    <div className="mt-1 truncate text-sm font-semibold text-mist-100">
                                      {item.packageName}
                                    </div>
                                    <div className="text-mist-400">{item.vendorName}</div>
                                  </div>

                                  {isRequiredDomain ? (
                                    <span className="shrink-0 rounded-md border border-rev/30 bg-rev/15 px-2 py-0.5 text-[11px] font-semibold text-rev">
                                      Bắt buộc
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setItems((prev) => prev.filter((entry) => entry.uid !== item.uid))
                                      }
                                      className="shrink-0 rounded-md border border-danger/30 bg-danger/10 px-2 py-0.5 text-[11px] font-medium text-danger transition-colors hover:bg-danger/20"
                                    >
                                      Bỏ
                                    </button>
                                  )}
                                </div>

                                <div className="flex items-center justify-between gap-2 border-t border-ink-800 pt-2">
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      aria-label={`Thời lượng ${item.packageName}`}
                                      type="number"
                                      min={1}
                                      value={item.duration}
                                      {...register(`items.${item.uid}.duration`, {
                                        valueAsNumber: true,
                                        onChange: (event) =>
                                          updateItem(item.uid, {
                                            duration: Math.max(1, Number(event.target.value)),
                                          }),
                                      })}
                                      className="field w-16 bg-ink-900 px-2 py-1 text-mist-100"
                                    />
                                    <span className="text-mist-300">{periodLabel(item.durationUnit)}</span>
                                  </div>
                                  <span className="font-semibold text-mist-100">
                                    {formatVND(line.selling)}
                                  </span>
                                </div>

                                <label className="block text-mist-300">
                                  <span className="text-[11px] text-mist-400">Ngày bắt đầu</span>
                                  <input
                                    aria-label={`Ngày bắt đầu ${item.packageName}`}
                                    type="date"
                                    required
                                    value={item.startDate}
                                    {...register(`items.${item.uid}.startDate`, {
                                      onChange: (event) =>
                                        updateItem(item.uid, { startDate: event.target.value }),
                                    })}
                                    className="field mt-1 bg-ink-900 px-2 py-1 text-mist-100"
                                  />
                                </label>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </aside>
                  </div>
                </section>
              )}

              {step === 4 && (
                <section className="space-y-4">
                  <div>
                    <h4 className="text-sm font-semibold text-mist-100">Xem lại và xác nhận</h4>
                    <p className="mt-1 text-xs text-mist-400">
                      Kiểm tra thông tin và chi phí trước khi tạo dự án.
                    </p>
                  </div>
                  <div className="grid gap-3 rounded-lg border bg-ink-900/60 p-4 sm:grid-cols-2">
                    <div>
                      <div className="text-xs text-mist-400">Khách hàng</div>
                      <div className="font-medium text-mist-100">
                        {customers.find((customer) => customer._id === customerId)?.fullName || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-mist-400">Tên dự án / tên miền</div>
                      <div className="font-medium text-mist-100">{projectName || '—'}</div>
                    </div>
                    {isAdmin && (
                      <div>
                        <div className="text-xs text-mist-400">PM phụ trách</div>
                        <div className="font-medium text-mist-100">
                          {pmOptions.find((pm) => pm._id === leadId)?.displayName || '—'}
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="overflow-x-auto rounded-lg border">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-ink-900/60 text-mist-300">
                        <tr>
                          <th className="px-3 py-2">Dịch vụ / Gói</th>
                          <th className="px-3 py-2">Thời lượng</th>
                          <th className="px-3 py-2">Ngày bắt đầu</th>
                          <th className="px-3 py-2 text-right">Thành tiền</th>
                          <th className="px-3 py-2 text-right">VAT</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {items.map((item) => {
                          const line = calcLine(item)
                          return (
                            <tr key={item.uid}>
                              <td className="px-3 py-2">
                                <div className="font-medium text-mist-100">{item.serviceName} · {item.packageName}</div>
                                <div className="text-mist-400">{item.vendorName}</div>
                              </td>
                              <td className="px-3 py-2">{item.duration} {periodLabel(item.durationUnit)}</td>
                              <td className="px-3 py-2">{item.startDate}</td>
                              <td className="px-3 py-2 text-right">{formatVND(line.selling)}</td>
                              <td className="px-3 py-2 text-right">{formatVND(line.vat)} ({item.vatRate}%)</td>
                            </tr>
                          )
                        })}
                        {items.length === 0 && (
                          <tr>
                            <td colSpan={5} className="px-3 py-4 text-center text-mist-400">
                              Không có dịch vụ bổ sung.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-3">
                    <div>
                      <label className="label">Phí làm web (VND)</label>
                      <input
                        type="number"
                        min={0}
                        value={websiteDevFee}
                        {...register('websiteDevFee', {
                          valueAsNumber: true,
                          onChange: (event) => setWebsiteDevFee(Number(event.target.value)),
                        })}
                        className="field"
                      />
                    </div>
                    <div>
                      <label className="label">
                        Chi phí làm web (VND, không bắt buộc)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={websiteDevCost}
                        {...register('websiteDevCost', {
                          valueAsNumber: true,
                          onChange: (event) => setWebsiteDevCost(Number(event.target.value)),
                        })}
                        className="field"
                      />
                    </div>
                    <div>
                      <label className="label">Giảm giá (VND)</label>
                      <input
                        type="number"
                        min={0}
                        value={discount}
                        {...register('discount', {
                          valueAsNumber: true,
                          onChange: (event) => setDiscount(Number(event.target.value)),
                        })}
                        className="field"
                      />
                    </div>
                  </div>
                  <div className="space-y-2 rounded-lg bg-ink-900/60 p-4 text-sm">
                    <div className="flex justify-between text-mist-300">
                      <span>Phí làm web</span><span>{formatVND(websiteDevFee)}</span>
                    </div>
                    <div className="flex justify-between text-mist-300">
                      <span>Dịch vụ ({items.length} gói)</span><span>{formatVND(totals.serviceTotal)}</span>
                    </div>
                    <div className="flex justify-between text-mist-300">
                      <span>VAT dịch vụ</span><span>{formatVND(totals.vatTotal)}</span>
                    </div>
                    <div className="flex justify-between text-mist-300">
                      <span>Giảm giá</span><span>- {formatVND(discount)}</span>
                    </div>
                    <p className="text-right text-xs text-mist-400">
                      Giảm doanh thu chưa VAT: {formatVND(totals.discountExVat)} · Giảm VAT: {formatVND(totals.discountVat)}
                    </p>
                    <div className="flex justify-between border-t pt-2 text-base font-bold text-mist-100">
                      <span>Tổng cộng</span><span className="text-rev">{formatVND(totals.grand)}</span>
                    </div>
                    <div className="flex justify-between text-sm font-semibold text-profit">
                      <span>Lợi nhuận dự kiến</span><span>{formatVND(totals.profit)}</span>
                    </div>
                  </div>
                </section>
              )}

              <div className="flex justify-between gap-2 border-t pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setFormError('')
                    if (step === 1) onClose()
                    else setStep((current) => Math.max(1, current - 1))
                  }}
                  className="btn btn-ghost text-sm"
                >
                  {step === 1 ? 'Hủy' : 'Quay lại'}
                </button>
                {step < 4 ? (
                  <button
                    key="next-step"
                    type="button"
                    onClick={(event) => {
                      event.preventDefault()
                      goToNextStep()
                    }}
                    className="btn btn-primary text-sm"
                  >
                    Tiếp tục
                  </button>
                ) : (
                  <button
                    key="submit-project"
                    type="submit"
                    disabled={loading}
                    className="btn btn-primary text-sm"
                  >
                    {loading ? 'Đang tạo...' : 'Xác nhận tạo dự án'}
                  </button>
                )}
              </div>
          </>


        </form>
      </div>
    </div>
  )
}


export function ProjectCreateModal({ onClose }: { onClose: () => void }) {
  return <ProjectCreateModalBody onClose={onClose} />
}