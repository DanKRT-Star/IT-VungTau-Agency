import { Plus as IconPlus, X as IconX } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useCustomerStore } from '../../stores/useCustomerStore'
import { useProjectStore } from '../../stores/useProjectStore'
import { useServiceStore } from '../../stores/useServiceStore'
import { useStaffStore } from '../../stores/useStaffStore'
import { useDraftItems } from '../../hooks/useDraftItems'
import type { ServicePackage } from '../../types/service'
import { formatVND } from '../../utils/format'
import {
  buildPreviewDomainName,
  calcTotals,
  isDomain,
  isValidDomainBaseName,
  isValidFullDomain,
  periodLabel,
  todayInput,
  toServiceItemPayload,
  validateDiscount,
} from '../../utils/projectDraft'
import { FormModal } from '../ui/FormModal'
import { SearchableSelect } from '../ui/SearchAbleSelect'
import { DraftItemsTable } from './draft/DraftItemsTable'
import { PackagePicker } from './draft/PackagePicker'
import { ProjectMoneyFields } from './draft/ProjectMoneyFields'
import { ProjectTotalsSummary } from './draft/ProjectTotalsSummary'
import { usePermissions } from '../../hooks/usePermissions'
import { PERM } from '../../utils/permissions'

const STEPS = ['Khách hàng & tên miền', 'Tên miền website', 'Dịch vụ', 'Xác nhận']
const LAST_STEP = STEPS.length

function ProjectCreateModalBody({ onClose }: { onClose: () => void }) {
  const { customers } = useCustomerStore()
  const { services } = useServiceStore()
  const { createProject, loading } = useProjectStore()
  const { staffAccounts, fetchStaffAccounts } = useStaffStore()

  // Người có quyền "chọn Lead" thì chọn người phụ trách; người có quyền "làm Lead" mà không chọn thì backend tự gán chính họ
  const { canAssignLead, canBeLead, canViewStaff } = usePermissions()
  const pmOptions = useMemo(
    () =>
      staffAccounts.filter((a) => a.isActive && a.permissions?.includes(PERM.projectLead)),
    [staffAccounts]
  )
  useEffect(() => {
    if (canAssignLead && canViewStaff) void fetchStaffAccounts()
  }, [canAssignLead, canViewStaff, fetchStaffAccounts])

  const customerSelectOptions = useMemo(
    () =>
      customers.map((c) => ({
        value: c._id,
        label: c.fullName,
        subLabel: c.phone
      })),
    [customers]
  )

  const pmSelectOptions = useMemo(
    () =>
      pmOptions.map((pm) => ({
        value: pm._id,
        label: pm.displayName,
        subLabel: pm.email,
        keywords: pm.username,
      })),
    [pmOptions]
  )

  const { items, setItems, vendorOf, isAdded, addPackage, updateItem, removeItem } = useDraftItems()

  const [step, setStep] = useState(1)
  const [formError, setFormError] = useState('')

  // Bước 1
  const [customerId, setCustomerId] = useState('')
  const [leadId, setLeadId] = useState('')
  // true = khách đã có tên miền; false = thuê tên miền bên mình
  const [hasExistingDomain, setHasExistingDomain] = useState(false)
  const [domainChoiceSelected, setDomainChoiceSelected] = useState(false)

  // Bước 2
  const [projectName, setProjectName] = useState('')
  const [domainBaseName, setDomainBaseName] = useState('')
  const [domainDuration, setDomainDuration] = useState(1)
  const [domainStartDate, setDomainStartDate] = useState(todayInput)
  const [domainKeyword, setDomainKeyword] = useState('')

  // Bước 4
  const [money, setMoney] = useState({ websiteDevFee: 0, websiteDevCost: 0, discount: 0 })
  const [createWorkspace, setCreateWorkspace] = useState(false)
  const [workspaceName, setWorkspaceName] = useState('')

  const domainService = useMemo(() => services.find((s) => isDomain(s)) ?? null, [services])
  const otherServices = useMemo(() => services.filter((s) => !isDomain(s)), [services])
  const isDomainItem = (serviceId: string) => !!domainService && serviceId === domainService._id
  const domainItem = items.find((i) => isDomainItem(i.serviceId))

  const totals = useMemo(
    () => calcTotals(items, money.websiteDevFee, money.websiteDevCost, money.discount),
    [items, money]
  )

  const domainPackages = useMemo(() => {
    if (!domainService) return []
    const kw = domainKeyword.trim().toLowerCase()
    return domainService.packages.filter((pkg) => {
      if (!kw) return true
      return (
        vendorOf(pkg.vendorId).name.toLowerCase().includes(kw) ||
        pkg.packageName.toLowerCase().includes(kw) ||
        buildPreviewDomainName(domainBaseName, pkg.packageName).toLowerCase().includes(kw)
      )
    })
  }, [domainService, domainKeyword, domainBaseName, vendorOf])

  const clearError = () => formError && setFormError('')

  const chooseDomainMode = (alreadyHasDomain: boolean) => {
    setHasExistingDomain(alreadyHasDomain)
    setDomainChoiceSelected(true)
    setFormError('')
    setDomainBaseName('')
    setProjectName('')
    setItems((prev) => prev.filter((i) => !isDomainItem(i.serviceId)))
  }

  // Ô nhập ở bước 2: tên miền đầy đủ (đã có miền) hoặc tên gốc website (thuê miền)
  const handleNameChange = (value: string) => {
    clearError()
    if (hasExistingDomain) {
      setProjectName(value)
      return
    }
    setDomainBaseName(value)
    const pkg = domainService?.packages.find((p) => p._id === domainItem?.packageId)
    const fullDomain = pkg ? buildPreviewDomainName(value, pkg.packageName) : value
    setProjectName(fullDomain)
    if (domainItem) updateItem(domainItem.uid, { packageName: fullDomain })
  }

  const selectDomainPackage = (pkg: ServicePackage) => {
    if (!domainService) return
    const base = domainBaseName.trim()
    if (!isValidDomainBaseName(base)) {
      setFormError(
        'Vui lòng nhập tên website hợp lệ (chỉ gồm chữ, số và dấu gạch ngang, không ký tự đặc biệt) trước khi chọn gói miền.'
      )
      return
    }
    setFormError('')
    const fullDomain = buildPreviewDomainName(base, pkg.packageName)
    setProjectName(fullDomain)
    // Chỉ giữ 1 gói miền: chọn gói khác sẽ thay gói cũ
    setItems((prev) => prev.filter((i) => !isDomainItem(i.serviceId)))
    addPackage(domainService, pkg, {
      duration: domainDuration,
      startDate: domainStartDate,
      packageName: fullDomain,
    })
  }

  const validateStep = (current: number): string => {
    if (current === 1) {
      if (!customerId) return 'Vui lòng chọn khách hàng trước khi tiếp tục.'
      if (canAssignLead && !canBeLead && !leadId) return 'Vui lòng chọn người phụ trách dự án.'
      if (!domainChoiceSelected) return 'Vui lòng cho biết khách hàng đã có tên miền hay chưa.'
    }
    if (current === 2) {
      if (hasExistingDomain) {
        if (!isValidFullDomain(projectName))
          return 'Vui lòng nhập tên miền đầy đủ hợp lệ (VD: example.com, shop-abc.vn).'
      } else {
        if (!isValidDomainBaseName(domainBaseName))
          return 'Tên website chỉ được gồm chữ, số và dấu gạch ngang ở giữa; không có khoảng trắng hay ký tự đặc biệt.'
        if (!domainItem) return 'Vui lòng chọn một gói tên miền để tiếp tục.'
        if (!isValidFullDomain(projectName))
          return 'Tên dự án theo tên miền chưa hợp lệ. Hãy nhập tên và chọn gói tên miền để ghép đuôi.'
      }
    }
    if (current === 3 && items.some((i) => !i.startDate))
      return 'Vui lòng chọn ngày bắt đầu cho từng dịch vụ đã chọn.'
    if (current === LAST_STEP) return validateDiscount(money.discount, totals.invoiceTotal)
    return ''
  }

  const goNext = () => {
    const error = validateStep(step)
    setFormError(error)
    if (!error) setStep((s) => Math.min(LAST_STEP, s + 1))
  }

  const goBack = () => {
    setFormError('')
    if (step === 1) onClose()
    else setStep((s) => s - 1)
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (step < LAST_STEP) return goNext()

    // Kiểm tra lại toàn bộ các bước trước khi gửi
    for (let s = 1; s <= LAST_STEP; s++) {
      const error = validateStep(s)
      if (error) {
        setFormError(error)
        setStep(s)
        return
      }
    }

    // Không gửi status: backend tự đặt (DRAFT nếu chưa có phí và chưa có gói, ngược lại ACTIVE)
    const created = await createProject({
      customerId,
      ...(canAssignLead && leadId ? { leadId } : {}),
      projectName: projectName.trim(),
      ...money,
      serviceItems: items.map(toServiceItemPayload),
      ...(createWorkspace
        ? {
            createWorkspace: true,
            ...(workspaceName.trim() ? { workspaceName: workspaceName.trim() } : {}),
          }
        : {}),
    })
    if (created) onClose()
    else setFormError(useProjectStore.getState().error || 'Không thể tạo dự án')
  }

  const customerName = customers.find((c) => c._id === customerId)?.fullName || '—'
  const pmName = pmOptions.find((pm) => pm._id === leadId)?.displayName || '—'

  const choiceClass = (active: boolean) =>
    `rounded-lg border p-3 text-left text-sm transition-colors ${
      active
        ? 'border-success bg-success/10 font-semibold text-success'
        : 'border-line hover:bg-hover/40'
    }`

  return (
    <FormModal title="Tạo dự án mới" onClose={onClose} maxWidth="max-w-6xl">
      <form onSubmit={handleSubmit} className="space-y-4">
        {formError && (
          <div role="alert" className="alert-error">
            {formError}
          </div>
        )}

        <ol className="grid grid-cols-4 gap-2" aria-label="Các bước">
          {STEPS.map((label, index) => {
            const n = index + 1
            return (
              <li
                key={label}
                aria-current={step === n ? 'step' : undefined}
                className={`rounded-lg border px-2 py-2 text-center text-xs sm:px-3 ${
                  step === n
                    ? 'border-success bg-success/10 font-semibold text-success'
                    : step > n
                      ? 'border-success/30 bg-success/10 text-success'
                      : 'border-line text-fg-muted'
                }`}
              >
                <span className="mr-1 font-bold">{n}.</span>
                {label}
              </li>
            )
          })}
        </ol>

        {step === 1 && (
          <section className="space-y-4 rounded-xl border border-line p-4">
            <div>
              <h4 className="text-sm font-semibold text-fg">Thông tin khách hàng</h4>
              <p className="mt-1 text-xs text-fg-muted">
                Chọn khách hàng và cho biết tình trạng tên miền để thiết lập bước tiếp theo.
              </p>
            </div>
            <div>
              <label className="label">Khách hàng</label>
              <SearchableSelect
                ariaLabel="Khách hàng"
                placeholder="Tìm tên, SĐT hoặc email khách hàng..."
                emptyOptionLabel="-- Chọn khách hàng --"
                options={customerSelectOptions}
                value={customerId}
                onChange={(val) => {
                  setCustomerId(val)
                  clearError()
                }}
              />
            </div>
            {canAssignLead && (
              <div>
                <label className="label">PM phụ trách dự án</label>
                <SearchableSelect
                  ariaLabel="PM phụ trách dự án"
                  placeholder="Tìm tên hoặc email PM..."
                  emptyOptionLabel="-- Chọn PM phụ trách --"
                  options={pmSelectOptions}
                  value={leadId}
                  onChange={(val) => {
                    setLeadId(val)
                    clearError()
                  }}
                />
                <p className="mt-1 text-xs text-fg-muted">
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
              <legend className="mb-2 text-xs font-medium text-fg-soft">
                Khách hàng đã có tên miền chưa?
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  aria-pressed={domainChoiceSelected && hasExistingDomain}
                  onClick={() => chooseDomainMode(true)}
                  className={choiceClass(domainChoiceSelected && hasExistingDomain)}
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
                  className={choiceClass(domainChoiceSelected && !hasExistingDomain)}
                >
                  Chưa có tên miền
                  <span className="mt-1 block text-xs font-normal text-fg-muted">
                    Chọn tên website và gói tên miền
                  </span>
                </button>
              </div>
            </fieldset>
          </section>
        )}

        {step === 2 && (
          <section className="space-y-4 rounded-xl border border-line p-4">
            {hasExistingDomain ? (
              <>
                <div>
                  <h4 className="text-sm font-semibold text-fg">Tên miền hiện có</h4>
                  <p className="mt-1 text-xs text-fg-muted">
                    Nhập tên miền đầy đủ, bao gồm đuôi miền.
                  </p>
                </div>
                <div>
                  <label className="label">Tên miền</label>
                  <input
                    required
                    value={projectName}
                    onChange={(e) => handleNameChange(e.target.value)}
                    placeholder="VD: example.com hoặc shop-abc.vn"
                    className="field"
                  />
                  <p className="mt-1 text-xs text-fg-muted">
                    Định dạng: tên miền có ít nhất một dấu chấm, không có khoảng trắng.
                  </p>
                </div>
              </>
            ) : (
              <>
                <div>
                  <h4 className="text-sm font-semibold text-fg">Tên website và tên miền</h4>
                  <p className="mt-1 text-xs text-fg-muted">
                    Tên website chỉ gồm chữ không dấu, số và dấu gạch ngang ở giữa; không dùng khoảng
                    trắng hay ký tự đặc biệt.
                  </p>
                </div>
                <div>
                  <label className="label">Tên website mong muốn</label>
                  <input
                    required
                    value={domainBaseName}
                    onChange={(e) => handleNameChange(e.target.value)}
                    placeholder="VD: shop-abc"
                    className="field"
                  />
                  {projectName && domainItem && (
                    <p className="mt-1 text-xs text-success">Tên miền hoàn chỉnh: {projectName}</p>
                  )}
                </div>
                {!domainService ? (
                  <p className="alert-warning text-xs">
                    Chưa tìm thấy dịch vụ tên miền trong danh mục dịch vụ.
                  </p>
                ) : (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="label">Thời lượng</label>
                        <input
                          type="number"
                          min={1}
                          value={domainDuration}
                          onChange={(e) =>
                            setDomainDuration(Math.max(1, Math.floor(Number(e.target.value)) || 1))
                          }
                          className="field"
                        />
                      </div>
                      <div>
                        <label className="label">Ngày bắt đầu</label>
                        <input
                          type="date"
                          value={domainStartDate}
                          onChange={(e) => setDomainStartDate(e.target.value)}
                          className="field"
                        />
                      </div>
                    </div>
                    <input
                      type="search"
                      aria-label="Tìm gói tên miền"
                      value={domainKeyword}
                      onChange={(e) => setDomainKeyword(e.target.value)}
                      placeholder="Tìm theo nhà cung cấp hoặc đuôi miền..."
                      className="field"
                    />
                    {domainPackages.length === 0 ? (
                      <p className="py-4 text-center text-xs text-fg-muted">
                        Không có gói tên miền phù hợp.
                      </p>
                    ) : (
                      <div className="grid max-h-72 gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
                        {domainPackages.map((pkg, index) => {
                          const selected = isAdded(domainService._id, pkg)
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
                                {vendorOf(pkg.vendorId).name}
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
              </>
            )}
          </section>
        )}

        {step === 3 && (
          <section className="space-y-4">
            <div>
              <h4 className="text-sm font-semibold text-fg">Chọn dịch vụ bổ sung</h4>
              <p className="mt-1 text-xs text-fg-muted">
                Chọn gói cần thêm cho dự án. Bạn có thể bỏ qua bước này.
              </p>
            </div>
            <PackagePicker
              services={otherServices}
              vendorNameOf={(vendorId) => vendorOf(vendorId).name}
              isAdded={isAdded}
              onAdd={(service, pkg, options) => {
                setFormError('')
                addPackage(service, pkg, options)
              }}
            />
            <div className="space-y-2">
              <h5 className="text-sm font-semibold text-fg">
                Gói đã chọn ({items.length}) ·{' '}
                <span className="text-success tabular-nums">{formatVND(totals.serviceTotal)}</span>
              </h5>
              <DraftItemsTable
                items={items}
                onUpdate={updateItem}
                onRemove={removeItem}
                lockReason={(item) => (isDomainItem(item.serviceId) ? 'Bắt buộc' : undefined)}
                emptyText="Chưa chọn gói nào."
              />
            </div>
          </section>
        )}

        {step === LAST_STEP && (
          <section className="space-y-4">
            <dl className="grid gap-3 rounded-xl border border-line bg-subtle/60 p-4 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-fg-muted">Khách hàng</dt>
                <dd className="font-medium text-fg">{customerName}</dd>
              </div>
              <div>
                <dt className="text-xs text-fg-muted">Tên dự án / tên miền</dt>
                <dd className="font-medium text-fg">{projectName || '—'}</dd>
              </div>
              {canAssignLead && (
                <div>
                  <dt className="text-xs text-fg-muted">PM phụ trách</dt>
                  <dd className="font-medium text-fg">{pmName}</dd>
                </div>
              )}
            </dl>
            <DraftItemsTable items={items} readOnly emptyText="Không có dịch vụ nào." />
            <div className="grid gap-4 rounded-xl border border-line p-4 sm:grid-cols-3">
              <ProjectMoneyFields
                {...money}
                onChange={(patch) => {
                  clearError()
                  setMoney((m) => ({ ...m, ...patch }))
                }}
              />
            </div>
            <ProjectTotalsSummary
              totals={totals}
              websiteDevFee={money.websiteDevFee}
              discount={money.discount}
              itemCount={items.length}
            />
            <div className="space-y-3 rounded-xl border border-line bg-subtle/40 p-4">
              <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-fg">
                <input
                  type="checkbox"
                  checked={createWorkspace}
                  onChange={(e) => setCreateWorkspace(e.target.checked)}
                />
                Tạo workspace làm việc liên kết với dự án này
              </label>
              {createWorkspace && (
                <label className="grid gap-1 text-xs font-medium text-fg-soft">
                  Tên workspace (để trống sẽ lấy theo tên dự án)
                  <input
                    maxLength={100}
                    value={workspaceName}
                    onChange={(e) => setWorkspaceName(e.target.value)}
                    placeholder={projectName || 'Tên workspace...'}
                    className="field h-10 text-sm"
                  />
                </label>
              )}
            </div>
          </section>
        )}

        <div className="flex justify-between gap-2 border-t border-line pt-4">
          <button type="button" onClick={goBack} className="gap-1.5 btn btn-ghost text-sm" title={step === 1 ? 'Hủy' : 'Quay lại'}>
            <IconX className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">{step === 1 ? 'Hủy' : 'Quay lại'}</span>
          </button>
          {step < LAST_STEP ? (
            <button key="next" type="button" onClick={goNext} className="btn btn-primary text-sm">
              Tiếp tục
            </button>
          ) : (
            <button key="submit" type="submit" disabled={loading} className="gap-1.5 btn btn-primary text-sm" title={loading ? 'Đang tạo...' : 'Xác nhận tạo dự án'}>
              <IconPlus className="size-4 shrink-0" aria-hidden />
              <span className="max-sm:sr-only">{loading ? 'Đang tạo...' : 'Xác nhận tạo dự án'}</span>
            </button>
          )}
        </div>
      </form>
    </FormModal>
  )
}

export function ProjectCreateModal({ onClose }: { onClose: () => void }) {
  return <ProjectCreateModalBody onClose={onClose} />
}