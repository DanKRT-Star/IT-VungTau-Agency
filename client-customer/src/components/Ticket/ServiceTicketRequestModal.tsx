import { Send, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { portalService } from '../../services/portalService'
import { portalTicketService } from '../../services/portalTicketService'
import type { PortalCatalogPackage, PortalCatalogService, PortalProject } from '../../types/portal'
import type { PortalTicket } from '../../types/ticket'
import { getApiErrorMessage } from '../../utils/apiError'
import {
  buildPreviewDomainName,
  isDomainService,
  isValidDomainBaseName,
  isValidFullDomain,
} from '../../utils/domain'
import { formatVND, unitLabel } from '../../utils/format'
import { PortalPackagePicker } from './PortalPackagePicker'

export type ServiceTicketRequestType =
  | 'PROJECT_CREATE'
  | 'SERVICE_ADD'
  | 'SERVICE_RENEW'
  | 'SERVICE_CANCEL'

interface Props {
  initialType?: ServiceTicketRequestType
  initialProjectId?: string
  initialItemId?: string
  initialCancelAction?: 'CANCEL' | 'UNDO_CANCEL'
  projects?: PortalProject[]
  onClose: () => void
  onCreated: (ticket: PortalTicket) => void
}

const DEFAULT_TITLES: Record<ServiceTicketRequestType, string> = {
  PROJECT_CREATE: 'Yêu cầu tạo dự án mới',
  SERVICE_ADD: 'Yêu cầu thêm gói dịch vụ',
  SERVICE_RENEW: 'Yêu cầu gia hạn gói dịch vụ',
  SERVICE_CANCEL: 'Yêu cầu hủy gói dịch vụ',
}

export function ServiceTicketRequestModal({
  initialType = 'PROJECT_CREATE',
  initialProjectId = '',
  initialItemId = '',
  initialCancelAction = 'CANCEL',
  projects: providedProjects,
  onClose,
  onCreated,
}: Props) {
  const [type, setType] = useState<ServiceTicketRequestType>(initialType)
  const [projects, setProjects] = useState<PortalProject[]>(providedProjects ?? [])
  const [catalog, setCatalog] = useState<PortalCatalogService[]>([])
  const [projectId, setProjectId] = useState(initialProjectId)
  const [title, setTitle] = useState(
    initialType === 'SERVICE_CANCEL' && initialCancelAction === 'UNDO_CANCEL'
      ? 'Yêu cầu rút yêu cầu hủy gói dịch vụ'
      : DEFAULT_TITLES[initialType]
  )
  const [description, setDescription] = useState('')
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
  const [cancelAction, setCancelAction] = useState<'CANCEL' | 'UNDO_CANCEL'>(initialCancelAction)
  const [itemSelections, setItemSelections] = useState<
    Record<string, { checked: boolean; duration: number }>
  >(() => (initialItemId ? { [initialItemId]: { checked: true, duration: 1 } } : {}))
  const [loadingData, setLoadingData] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoadingData(true)
      try {
        const [catalogData, servicesData] = await Promise.all([
          portalService.fetchCatalog(),
          providedProjects ? Promise.resolve(null) : portalService.fetchServices(),
        ])
        if (!active) return
        setCatalog(catalogData)
        if (servicesData) setProjects(servicesData.projects)
      } catch (err) {
        if (!active) return
        setError(getApiErrorMessage(err, 'Không tải được danh mục dịch vụ'))
      } finally {
        if (active) setLoadingData(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [providedProjects])

  const domainService = useMemo(
    () => catalog.find((svc) => isDomainService(svc)) ?? null,
    [catalog]
  )
  const otherServices = useMemo(
    () => catalog.filter((svc) => !isDomainService(svc)),
    [catalog]
  )
  const domainPackageIds = useMemo(
    () => new Set((domainService?.packages ?? []).map((pkg) => pkg._id)),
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
        pkg.packageName.toLowerCase().includes(kw) ||
        buildPreviewDomainName(domainBaseName, pkg.packageName).toLowerCase().includes(kw)
      )
    })
  }, [domainService, domainKeyword, domainBaseName])

  const allPackages = useMemo(
    () =>
      catalog.flatMap((svc) =>
        svc.packages.map((pkg) => ({
          serviceName: svc.name,
          ...pkg,
        }))
      ),
    [catalog]
  )

  const selectedProject = useMemo(
    () => projects.find((p) => p._id === projectId) ?? null,
    [projects, projectId]
  )

  const eligibleItems = useMemo(() => {
    if (!selectedProject) return []
    if (type === 'SERVICE_RENEW') {
      return selectedProject.serviceItems.filter((i) => i.status !== 'CANCELLED')
    }
    if (type === 'SERVICE_CANCEL') {
      return cancelAction === 'UNDO_CANCEL'
        ? selectedProject.serviceItems.filter(
            (i) => i.cancelAtEnd && ['ACTIVE', 'EXPIRING_SOON'].includes(i.status)
          )
        : selectedProject.serviceItems.filter((i) => i.status !== 'CANCELLED')
    }
    return []
  }, [selectedProject, type, cancelAction])

  const estimatedTotal = useMemo(() => {
    if (type === 'PROJECT_CREATE' || type === 'SERVICE_ADD') {
      const pkgMap = new Map(allPackages.map((p) => [p._id, p]))
      const pkgSum = catalogItems.reduce((sum, entry) => {
        const pkg = pkgMap.get(entry.packageId)
        if (!pkg) return sum
        return sum + Math.round(pkg.sellingPrice * entry.duration * (1 + pkg.vatRate / 100))
      }, 0)
      return (type === 'PROJECT_CREATE' ? Math.max(0, Math.round(proposedDevFee || 0)) : 0) + pkgSum
    }
    if (type === 'SERVICE_RENEW') {
      return eligibleItems.reduce((sum, item) => {
        const sel = itemSelections[item._id]
        if (!sel?.checked) return sum
        const price = Number(item.renewalPricing?.sellingPrice ?? item.sellingPrice ?? 0)
        const vat = Number(item.renewalPricing?.vatRate ?? item.vatRate ?? 0)
        return sum + Math.round(price * sel.duration * (1 + vat / 100))
      }, 0)
    }
    return 0
  }, [type, allPackages, catalogItems, proposedDevFee, eligibleItems, itemSelections])

  const handleTypeChange = (next: ServiceTicketRequestType) => {
    setType(next)
    setError(null)
    setCatalogItems([])
    setItemSelections({})
    setHasExistingDomain(false)
    setDomainChoiceSelected(false)
    setDomainBaseName('')
    setDomainDuration(1)
    setDomainKeyword('')
    setProposedProjectName('')
    if (next === 'PROJECT_CREATE') setProjectId('')
    setTitle(DEFAULT_TITLES[next])
  }

  const chooseDomainMode = (alreadyHasDomain: boolean) => {
    setHasExistingDomain(alreadyHasDomain)
    setDomainChoiceSelected(true)
    setError(null)
    setDomainBaseName('')
    setDomainKeyword('')
    setProposedProjectName('')
    setCatalogItems((prev) => prev.filter((entry) => !isDomainPackage(entry.packageId)))
  }

  const handleDomainNameChange = (value: string) => {
    if (error) setError(null)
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

  const selectDomainPackage = (pkg: PortalCatalogPackage) => {
    if (!domainService) return
    const base = domainBaseName.trim()
    if (!isValidDomainBaseName(base)) {
      setError(
        'Vui lòng nhập tên website hợp lệ (chỉ gồm chữ không dấu, số và dấu gạch ngang ở giữa) trước khi chọn gói miền.'
      )
      return
    }
    setError(null)
    const fullDomain = buildPreviewDomainName(base, pkg.packageName)
    setProposedProjectName(fullDomain)
    setCatalogItems((prev) => [
      { packageId: pkg._id, duration: domainDuration, packageName: fullDomain },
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!title.trim()) {
      setError('Vui lòng nhập tiêu đề yêu cầu.')
      return
    }

    let payload: Record<string, unknown>
    if (type === 'PROJECT_CREATE') {
      if (!domainChoiceSelected) {
        setError('Vui lòng cho biết bạn đã có tên miền sẵn hay chưa.')
        return
      }
      if (hasExistingDomain) {
        if (!isValidFullDomain(proposedProjectName)) {
          setError('Vui lòng nhập tên miền đầy đủ hợp lệ (VD: example.com, shop-abc.vn).')
          return
        }
        payload = {
          hasExistingDomain: true,
          projectName: proposedProjectName.trim(),
          websiteDevFee: Math.max(0, Math.round(proposedDevFee || 0)),
          items: catalogItems.filter((entry) => !isDomainPackage(entry.packageId)),
        }
      } else {
        if (!isValidDomainBaseName(domainBaseName)) {
          setError(
            'Tên website chỉ được gồm chữ không dấu, số và dấu gạch ngang ở giữa; không có khoảng trắng hay ký tự đặc biệt.'
          )
          return
        }
        if (domainService) {
          if (!domainEntry) {
            setError('Vui lòng chọn một gói tên miền để tiếp tục.')
            return
          }
          if (!isValidFullDomain(proposedProjectName)) {
            setError(
              'Tên miền hoàn chỉnh chưa hợp lệ. Hãy nhập tên website và chọn gói tên miền để ghép đuôi.'
            )
            return
          }
        }
        payload = {
          hasExistingDomain: false,
          domainBaseName: domainBaseName.trim(),
          projectName: (proposedProjectName.trim() || domainBaseName.trim()),
          websiteDevFee: Math.max(0, Math.round(proposedDevFee || 0)),
          items: catalogItems,
        }
      }
    } else if (type === 'SERVICE_ADD') {
      if (!projectId) {
        setError('Vui lòng chọn dự án cần thêm gói dịch vụ.')
        return
      }
      payload = { items: catalogItems }
    } else if (type === 'SERVICE_RENEW') {
      if (!projectId) {
        setError('Vui lòng chọn dự án.')
        return
      }
      const chosen = eligibleItems
        .filter((i) => itemSelections[i._id]?.checked)
        .map((i) => ({
          itemId: i._id,
          duration: Math.max(1, Math.floor(Number(itemSelections[i._id]?.duration) || 1)),
        }))
      if (chosen.length === 0) {
        setError('Vui lòng chọn ít nhất một gói dịch vụ cần gia hạn.')
        return
      }
      payload = { items: chosen }
    } else {
      if (!projectId) {
        setError('Vui lòng chọn dự án.')
        return
      }
      const chosen = eligibleItems
        .filter((i) => itemSelections[i._id]?.checked)
        .map((i) => ({ itemId: i._id }))
      if (chosen.length === 0) {
        setError('Vui lòng chọn ít nhất một gói dịch vụ.')
        return
      }
      payload = { action: cancelAction, items: chosen }
    }

    setSubmitting(true)
    try {
      const created = await portalTicketService.createTicket({
        type,
        ...(type !== 'PROJECT_CREATE' && projectId ? { projectId } : {}),
        title: title.trim(),
        description: description.trim(),
        payload,
      })
      toast.success(`Đã gửi yêu cầu ${created.ticketNumber}`)
      onCreated(created)
    } catch (err) {
      setError(getApiErrorMessage(err, 'Không thể gửi yêu cầu'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-canvas/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="surface my-8 max-h-[90vh] w-full max-w-4xl overflow-y-auto p-6 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-4 border-b border-line pb-3">
          <div>
            <h2 className="text-base font-semibold text-fg">Gửi yêu cầu dự án / gói dịch vụ</h2>
            <p className="mt-1 text-xs text-fg-muted">
              Yêu cầu của bạn sẽ được đội ngũ xem xét và duyệt trước khi thực hiện.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="btn btn-ghost"
            aria-label="Đóng"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {error && (
            <div role="alert" className="alert-error py-2 text-xs">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="service-ticket-type">
                Loại yêu cầu *
              </label>
              <select
                id="service-ticket-type"
                value={type}
                onChange={(e) => handleTypeChange(e.target.value as ServiceTicketRequestType)}
                className="field"
              >
                <option value="PROJECT_CREATE">Tạo dự án mới</option>
                <option value="SERVICE_ADD">Thêm gói dịch vụ</option>
                <option value="SERVICE_RENEW">Gia hạn gói dịch vụ</option>
                <option value="SERVICE_CANCEL">Hủy / rút hủy gói dịch vụ</option>
              </select>
            </div>

            {type !== 'PROJECT_CREATE' && (
              <div>
                <label className="label" htmlFor="service-ticket-project">
                  Dự án *
                </label>
                <select
                  id="service-ticket-project"
                  value={projectId}
                  required
                  onChange={(e) => {
                    setProjectId(e.target.value)
                    setItemSelections({})
                  }}
                  className="field"
                >
                  <option value="">-- Chọn dự án --</option>
                  {projects.map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.projectName}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <label className="label" htmlFor="service-ticket-title">
              Tiêu đề *
            </label>
            <input
              id="service-ticket-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="field"
            />
          </div>

          {(type === 'PROJECT_CREATE' || type === 'SERVICE_ADD') && (
            <div className="space-y-4 rounded-xl border border-line bg-subtle/40 p-4">
              {type === 'PROJECT_CREATE' && (
                <div className="space-y-4">
                  <fieldset>
                    <legend className="mb-2 text-xs font-semibold text-fg-soft">
                      Bạn đã có tên miền sẵn chưa? *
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
                          Nhập tên miền bạn đang sở hữu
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
                    <div className="space-y-3 rounded-xl border border-line bg-surface/70 p-3.5">
                      <div>
                        <label className="label" htmlFor="portal-existing-domain">
                          Tên miền hiện có *
                        </label>
                        <input
                          id="portal-existing-domain"
                          value={proposedProjectName}
                          onChange={(e) => handleDomainNameChange(e.target.value)}
                          placeholder="VD: example.com hoặc shop-abc.vn"
                          className="field"
                        />
                        <p className="mt-1 text-xs text-fg-muted">
                          Định dạng: tên miền đầy đủ có ít nhất một dấu chấm, không có khoảng trắng.
                        </p>
                      </div>
                    </div>
                  )}

                  {domainChoiceSelected && !hasExistingDomain && (
                    <div className="space-y-3 rounded-xl border border-line bg-surface/70 p-3.5">
                      <div>
                        <label className="label" htmlFor="portal-domain-base">
                          Tên website mong muốn *
                        </label>
                        <input
                          id="portal-domain-base"
                          value={domainBaseName}
                          onChange={(e) => handleDomainNameChange(e.target.value)}
                          placeholder="VD: shop-abc"
                          className="field"
                        />
                        <p className="mt-1 text-xs text-fg-muted">
                          Chỉ gồm chữ không dấu, số và dấu gạch ngang ở giữa; không có khoảng trắng
                          hay ký tự đặc biệt.
                        </p>
                        {proposedProjectName && domainEntry && (
                          <p className="mt-1 text-xs font-medium text-success">
                            Tên miền hoàn chỉnh: {proposedProjectName}
                          </p>
                        )}
                      </div>

                      {loadingData ? (
                        <p className="text-xs text-fg-muted">Đang tải gói tên miền...</p>
                      ) : !domainService ? (
                        <p className="alert-warning py-2 text-xs">
                          Chưa tìm thấy dịch vụ tên miền trong danh mục dịch vụ. Đội ngũ sẽ tư vấn
                          gói tên miền phù hợp sau khi nhận yêu cầu.
                        </p>
                      ) : (
                        <>
                          <div className="grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
                            <div>
                              <label htmlFor="portal-domain-duration" className="label">
                                Thời lượng
                              </label>
                              <input
                                id="portal-domain-duration"
                                type="number"
                                min={1}
                                max={120}
                                value={domainDuration}
                                onChange={(e) => handleDomainDurationChange(e.target.value)}
                                className="field tabular-nums"
                              />
                            </div>
                            <div>
                              <label htmlFor="portal-domain-search" className="label">
                                Tìm đuôi miền
                              </label>
                              <input
                                id="portal-domain-search"
                                type="search"
                                value={domainKeyword}
                                onChange={(e) => setDomainKeyword(e.target.value)}
                                placeholder="Tìm theo đuôi miền (.com, .vn...)..."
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
                              {domainPackages.map((pkg) => {
                                const selected = domainEntry?.packageId === pkg._id
                                const grossUnit = Math.round(
                                  pkg.sellingPrice * (1 + pkg.vatRate / 100)
                                )
                                return (
                                  <button
                                    key={pkg._id}
                                    type="button"
                                    aria-pressed={selected}
                                    onClick={() => selectDomainPackage(pkg)}
                                    className={`space-y-1 rounded-lg border bg-subtle/60 p-3 text-left text-xs transition ${
                                      selected
                                        ? 'border-success bg-success/10 ring-1 ring-success/40'
                                        : 'border-line hover:border-warning/60'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-semibold text-success">
                                        {domainService.name}
                                      </span>
                                      <span className="font-medium text-success">
                                        {selected ? 'Đã chọn' : 'Chọn gói'}
                                      </span>
                                    </div>
                                    <div className="truncate text-sm font-bold text-fg">
                                      {buildPreviewDomainName(domainBaseName, pkg.packageName)}
                                    </div>
                                    <div className="flex justify-between gap-2 text-fg-muted">
                                      <span>
                                        {formatVND(pkg.sellingPrice)} / {unitLabel(pkg.unitPeriod)}
                                      </span>
                                      <span className="tabular-nums">
                                        VAT {pkg.vatRate}% ({formatVND(grossUnit)})
                                      </span>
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
                    <label className="label" htmlFor="portal-dev-fee">
                      Ngân sách làm web dự kiến (VNĐ)
                    </label>
                    <input
                      id="portal-dev-fee"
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
                <h3 className="text-xs font-semibold tracking-wider text-fg-soft uppercase">
                  {type === 'PROJECT_CREATE'
                    ? 'Chọn dịch vụ bổ sung từ bảng giá (tùy chọn)'
                    : 'Chọn gói dịch vụ từ bảng giá'}
                </h3>
                <PortalPackagePicker
                  services={type === 'PROJECT_CREATE' ? otherServices : catalog}
                  loading={loadingData}
                  isAdded={(pkgId) => catalogItems.some((item) => item.packageId === pkgId)}
                  onAdd={(_service, pkg, duration) => {
                    setCatalogItems((prev) =>
                      prev.some((item) => item.packageId === pkg._id)
                        ? prev
                        : [...prev, { packageId: pkg._id, duration }]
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
                    const pkg = allPackages.find((p) => p._id === entry.packageId)
                    if (!pkg) return null
                    const locked = type === 'PROJECT_CREATE' && isDomainPackage(entry.packageId)
                    const displayName = entry.packageName || pkg.packageName
                    const lineTotal = Math.round(
                      pkg.sellingPrice * entry.duration * (1 + pkg.vatRate / 100)
                    )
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
                          <span className="text-fg-muted">{unitLabel(pkg.unitPeriod)}</span>
                          <span className="w-24 text-right font-medium text-fg tabular-nums">
                            {formatVND(lineTotal)}
                          </span>
                          {locked ? (
                            <span className="rounded bg-success/10 px-1.5 py-0.5 text-[11px] font-medium text-success">
                              Bắt buộc
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setCatalogItems((prev) => prev.filter((_, i) => i !== idx))
                              }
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
            </div>
          )}

          {(type === 'SERVICE_RENEW' || type === 'SERVICE_CANCEL') && selectedProject && (
            <div className="space-y-3 rounded-xl border border-line bg-subtle/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold tracking-wider text-fg-soft uppercase">
                  {type === 'SERVICE_RENEW' ? 'Chọn gói cần gia hạn' : 'Chọn gói dịch vụ'}
                </h3>
                {type === 'SERVICE_CANCEL' && (
                  <select
                    value={cancelAction}
                    onChange={(e) => {
                      const next = e.target.value as 'CANCEL' | 'UNDO_CANCEL'
                      setCancelAction(next)
                      setItemSelections({})
                      setTitle(
                        next === 'UNDO_CANCEL'
                          ? 'Yêu cầu rút yêu cầu hủy gói dịch vụ'
                          : 'Yêu cầu hủy gói dịch vụ'
                      )
                    }}
                    className="field w-auto px-2.5 py-1 text-xs"
                  >
                    <option value="CANCEL">Yêu cầu hủy gói</option>
                    <option value="UNDO_CANCEL">Rút yêu cầu hủy gói</option>
                  </select>
                )}
              </div>

              {eligibleItems.length === 0 ? (
                <p className="text-xs text-fg-muted">
                  Không có gói dịch vụ phù hợp trong dự án này.
                </p>
              ) : (
                <div className="space-y-2">
                  {eligibleItems.map((item) => {
                    const sel = itemSelections[item._id] ?? { checked: false, duration: 1 }
                    const price = Number(item.renewalPricing?.sellingPrice ?? item.sellingPrice ?? 0)
                    const vat = Number(item.renewalPricing?.vatRate ?? item.vatRate ?? 0)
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
                                [item._id]: { ...sel, checked: e.target.checked },
                              }))
                            }
                          />
                          <span>{item.packageName}</span>
                        </label>
                        {type === 'SERVICE_RENEW' && sel.checked && (
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min={1}
                              max={120}
                              value={sel.duration}
                              onChange={(e) =>
                                setItemSelections((prev) => ({
                                  ...prev,
                                  [item._id]: {
                                    ...sel,
                                    duration: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                                  },
                                }))
                              }
                              className="field w-16 px-2 py-1"
                            />
                            <span className="text-fg-muted">{unitLabel(item.durationUnit)}</span>
                            <span className="font-medium text-fg tabular-nums">
                              {formatVND(Math.round(price * sel.duration * (1 + vat / 100)))}
                            </span>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {type !== 'SERVICE_CANCEL' && (
            <div className="rounded-xl border border-line bg-subtle/40 px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-fg-soft">Tổng tạm tính</span>
                <strong className="text-base text-success tabular-nums">
                  {formatVND(estimatedTotal)}
                </strong>
              </div>
              <p className="mt-1 text-fg-muted">
                Giá hiển thị chỉ là tạm tính; giá chính thức lấy từ bảng giá hiện hành khi thực hiện.
              </p>
            </div>
          )}

          <div>
            <label className="label" htmlFor="service-ticket-desc">
              Ghi chú bổ sung
            </label>
            <textarea
              id="service-ticket-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Mô tả thêm nhu cầu của bạn..."
              className="field"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <button type="button" onClick={onClose} disabled={submitting} className="btn btn-ghost">
              Hủy
            </button>
            <button type="submit" disabled={submitting} className="btn btn-primary">
              <Send className="size-4 shrink-0" aria-hidden />
              <span>{submitting ? 'Đang gửi...' : 'Gửi yêu cầu'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
