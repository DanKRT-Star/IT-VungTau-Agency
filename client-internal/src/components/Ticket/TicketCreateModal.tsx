import { Plus as IconPlus, X as IconX } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { usePermissions } from '../../hooks/usePermissions'
import { ticketService } from '../../services/ticketService'
import { useCustomerStore } from '../../stores/useCustomerStore'
import { useProjectStore } from '../../stores/useProjectStore'
import { useServiceStore } from '../../stores/useServiceStore'
import { useTicketStore } from '../../stores/useTicketStore'
import { useVendorStore } from '../../stores/useVendorStore'
import type { ServicePackage } from '../../types/service'
import type {
  EligibleInvoiceForTicket,
  InvoicePaymentMethod,
  TicketType,
} from '../../types/ticket'
import { getApiErrorMessage } from '../../utils/apiError'
import {
  buildPreviewDomainName,
  isDomain,
  isValidDomainBaseName,
  isValidFullDomain,
  resolveVendor,
} from '../../utils/projectDraft'
import { getActiveItemsBlockingProjectCancel } from '../../utils/ticket'
import { FormModal } from '../ui/FormModal'
import { SearchableSelect } from '../ui/SearchAbleSelect'
import { CatalogServiceSection } from './createModal/CatalogServiceSection'
import { InvoicePaymentSection } from './createModal/InvoicePaymentSection'
import { ProfileChangeSection } from './createModal/ProfileChangeSection'
import {
  ProjectCancelSection,
  ServiceItemSelectionSection,
} from './createModal/ProjectItemsSection'
import {
  computeProfileDiff,
  fromCustomer,
  isValidHttpUrl,
  makeAutoInvoiceTitle,
  toLocalDateTimeInput,
  type CatalogItemDraft,
  type CatalogPackageOption,
  type ProfileFormState,
} from './createModal/types'

interface Props {
  onClose: () => void
  onCreated?: (ticketId: string) => void
  defaultCustomerId?: string
}

export function TicketCreateModal({ onClose, onCreated, defaultCustomerId = '' }: Props) {
  const {
    canViewCustomers,
    canViewProjects,
    canViewServices,
    canViewVendors,
    canViewSupporters,
  } = usePermissions()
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
  const [catalogItems, setCatalogItems] = useState<CatalogItemDraft[]>([])
  const [itemSelections, setItemSelections] = useState<
    Record<string, { checked: boolean; duration: number }>
  >({})
  const [cancelAction, setCancelAction] = useState<'CANCEL' | 'UNDO_CANCEL'>('CANCEL')
  const [invoicesState, setInvoicesState] = useState<{
    customerId: string
    items: EligibleInvoiceForTicket[]
    error: string | null
  }>({ customerId: '', items: [], error: null })
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<InvoicePaymentMethod>('BANK_TRANSFER')
  const [paymentAmount, setPaymentAmount] = useState('')
  const [paymentPaidAt, setPaymentPaidAt] = useState(() => toLocalDateTimeInput())
  const [bankName, setBankName] = useState('')
  const [senderName, setSenderName] = useState('')
  const [senderAccountLast4, setSenderAccountLast4] = useState('')
  const [transactionRef, setTransactionRef] = useState('')
  const [transferNote, setTransferNote] = useState('')
  const [proofUrl, setProofUrl] = useState('')
  const [autoTitle, setAutoTitle] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  const [nowMs] = useState(() => Date.now())

  const invoiceFetchKey = type === 'INVOICE_PAYMENT' && customerId ? customerId : ''

  useEffect(() => {
    if (!invoiceFetchKey) return
    let active = true
    ticketService
      .fetchEligibleInvoices(invoiceFetchKey)
      .then((items) => {
        if (active) setInvoicesState({ customerId: invoiceFetchKey, items, error: null })
      })
      .catch((err) => {
        if (active) {
          setInvoicesState({
            customerId: invoiceFetchKey,
            items: [],
            error: getApiErrorMessage(err, 'Không tải được danh sách hóa đơn cần thanh toán'),
          })
        }
      })
    return () => {
      active = false
    }
  }, [invoiceFetchKey])

  const invoicesLoading = Boolean(invoiceFetchKey && invoicesState.customerId !== invoiceFetchKey)
  const eligibleInvoices = useMemo(
    () =>
      invoiceFetchKey && invoicesState.customerId === invoiceFetchKey ? invoicesState.items : [],
    [invoiceFetchKey, invoicesState]
  )
  const invoicesError =
    invoiceFetchKey && invoicesState.customerId === invoiceFetchKey ? invoicesState.error : null
  const selectedInvoice = useMemo(
    () => eligibleInvoices.find((inv) => inv._id === selectedInvoiceId) ?? null,
    [eligibleInvoices, selectedInvoiceId]
  )

  const resetInvoicePaymentFields = () => {
    setSelectedInvoiceId('')
    setPaymentMethod('BANK_TRANSFER')
    setPaymentAmount('')
    setPaymentPaidAt(toLocalDateTimeInput())
    setBankName('')
    setSenderName('')
    setSenderAccountLast4('')
    setTransactionRef('')
    setTransferNote('')
    setProofUrl('')
  }

  useEffect(() => {
    clearError()
    if (canViewCustomers && customers.length === 0) void fetchCustomers()
    if (canViewProjects && projects.length === 0) void fetchProjects()
    if (canViewServices && services.length === 0) void fetchServices()
    if (canViewVendors && canViewSupporters && vendors.length === 0) {
      void fetchVendorsAndSupporters()
    }
  }, [
    clearError,
    canViewCustomers,
    canViewProjects,
    canViewServices,
    canViewVendors,
    canViewSupporters,
    customers.length,
    fetchCustomers,
    projects.length,
    fetchProjects,
    services.length,
    fetchServices,
    vendors.length,
    fetchVendorsAndSupporters,
  ])

  const selectedCustomer = useMemo(
    () => customers.find((c) => c._id === customerId) ?? null,
    [customers, customerId]
  )

  const handleSelectCustomer = (nextId: string) => {
    setCustomerId(nextId)
    setProjectId('')
    setItemSelections({})
    resetInvoicePaymentFields()
    if (autoTitle && title === autoTitle) {
      setTitle('')
      setAutoTitle('')
    }
    const found = customers.find((c) => c._id === nextId)
    setProfileForm(found ? fromCustomer(found) : null)
    setLocalError(null)
  }

  const handleSelectInvoice = (inv: EligibleInvoiceForTicket) => {
    if (inv.pendingPaymentTicket) return
    setSelectedInvoiceId(inv._id)
    setPaymentAmount(String(inv.expectedAmount))
    const nextAuto = makeAutoInvoiceTitle(inv)
    if (!title.trim() || title === autoTitle) {
      setTitle(nextAuto)
      setAutoTitle(nextAuto)
    }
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
    resetInvoicePaymentFields()
    if (autoTitle && title === autoTitle) {
      setTitle('')
      setAutoTitle('')
    }
    if (
      nextType === 'PROJECT_CREATE' ||
      nextType === 'PROFILE_CHANGE' ||
      nextType === 'INVOICE_PAYMENT'
    ) {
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
          entry.packageId === domainEntry.packageId ? { ...entry, packageName: fullDomain } : entry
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

  const allCatalogPackages = useMemo<CatalogPackageOption[]>(
    () =>
      services
        .flatMap((svc) =>
          (svc.packages || []).map((pkg) => ({
            serviceName: svc.name,
            packageId: pkg._id || '',
            packageName: pkg.packageName,
            sellingPrice: Number(pkg.sellingPrice || 0),
            vatRate: Number(pkg.vatRate ?? 0),
            unitPeriod: pkg.unitPeriod,
          }))
        )
        .filter((p) => Boolean(p.packageId)),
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

  const projectCancelBlockedItems = useMemo(
    () =>
      selectedProject && type === 'PROJECT_CANCEL' && selectedProject.status !== 'DRAFT'
        ? getActiveItemsBlockingProjectCancel(selectedProject.serviceItems, nowMs)
        : [],
    [selectedProject, type, nowMs]
  )

  const projectCancelStatusError = useMemo(() => {
    if (!selectedProject || type !== 'PROJECT_CANCEL') return null
    if (selectedProject.status === 'CANCELLED') return 'Dự án này đã bị hủy trước đó.'
    if (selectedProject.status === 'COMPLETED') {
      return 'Dự án đã hoàn thành, không thể tạo yêu cầu hủy.'
    }
    return null
  }, [selectedProject, type])

  const canSubmitProjectCancel =
    type !== 'PROJECT_CANCEL' ||
    (Boolean(selectedProject) &&
      !projectCancelStatusError &&
      projectCancelBlockedItems.length === 0)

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
      const diff = computeProfileDiff(activeProfile, selectedCustomer)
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
        if (domainService && !domainEntry) {
          setLocalError('Vui lòng chọn một gói tên miền để tiếp tục.')
          return
        }
        if (domainService && !isValidFullDomain(proposedProjectName)) {
          setLocalError(
            'Tên miền hoàn chỉnh chưa hợp lệ. Hãy nhập tên website và chọn gói tên miền để ghép đuôi.'
          )
          return
        }
        payload = {
          hasExistingDomain: false,
          domainBaseName: domainBaseName.trim(),
          projectName: proposedProjectName.trim() || domainBaseName.trim(),
          websiteDevFee: Math.max(0, Math.round(Number(proposedDevFee) || 0)),
          items: catalogItems,
        }
      }
    } else if (type === 'PROJECT_CANCEL') {
      if (!selectedProject) {
        setLocalError('Vui lòng chọn dự án cần yêu cầu hủy.')
        return
      }
      if (projectCancelStatusError) {
        setLocalError(projectCancelStatusError)
        return
      }
      if (projectCancelBlockedItems.length > 0) {
        setLocalError(
          `Chỉ có thể hủy dự án khi tất cả gói dịch vụ đã được hủy hoặc hết hạn. Hiện còn ${projectCancelBlockedItems.length} gói chưa kết thúc.`
        )
        return
      }
      payload = description.trim() ? { reason: description.trim() } : {}
    } else if (type === 'SERVICE_ADD') {
      if (!projectId) {
        setLocalError('Vui lòng chọn dự án cần thêm gói dịch vụ.')
        return
      }
      if (catalogItems.length === 0) {
        setLocalError('Vui lòng chọn ít nhất một gói dịch vụ cần thêm.')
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
    } else if (type === 'INVOICE_PAYMENT') {
      if (!selectedInvoice) {
        setLocalError('Vui lòng chọn hóa đơn cần xác nhận thanh toán.')
        return
      }
      if (selectedInvoice.pendingPaymentTicket) {
        setLocalError('Hóa đơn này đã có yêu cầu thanh toán đang chờ xử lý.')
        return
      }
      const numericAmount = Number(paymentAmount)
      if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        setLocalError('Vui lòng nhập số tiền thanh toán hợp lệ.')
        return
      }
      const parsedPaidAt = paymentPaidAt ? new Date(paymentPaidAt) : null
      if (!parsedPaidAt || Number.isNaN(parsedPaidAt.getTime())) {
        setLocalError('Vui lòng chọn thời gian thanh toán hợp lệ.')
        return
      }
      const trimmedRef = transactionRef.trim()
      const trimmedNote = transferNote.trim()
      const trimmedSender = senderName.trim()
      const trimmedProof = proofUrl.trim()
      if (trimmedProof && !isValidHttpUrl(trimmedProof)) {
        setLocalError('Link biên lai chỉ chấp nhận địa chỉ http:// hoặc https:// hợp lệ.')
        return
      }
      if (
        paymentMethod === 'BANK_TRANSFER' &&
        !trimmedRef &&
        !trimmedNote &&
        !trimmedSender &&
        !trimmedProof
      ) {
        setLocalError(
          'Vui lòng nhập ít nhất một thông tin đối soát (mã giao dịch, nội dung chuyển khoản, tên người chuyển hoặc link biên lai).'
        )
        return
      }
      payload = {
        invoiceId: selectedInvoice._id,
        paymentMethod,
        amount: Math.round(numericAmount),
        paidAt: parsedPaidAt.toISOString(),
        bankName: bankName.trim(),
        senderName: trimmedSender,
        senderAccountLast4: senderAccountLast4.trim(),
        transactionRef: trimmedRef,
        transferNote: trimmedNote,
        proofUrl: trimmedProof,
      }
    }

    const created = await createTicket({
      type,
      customerId,
      ...(projectId &&
      type !== 'PROJECT_CREATE' &&
      type !== 'PROFILE_CHANGE' &&
      type !== 'INVOICE_PAYMENT'
        ? { projectId }
        : {}),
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
              <option value="PROJECT_CANCEL">Hủy dự án (Admin duyệt)</option>
              <option value="SERVICE_ADD">Thêm gói dịch vụ (KT Lead / Admin duyệt)</option>
              <option value="SERVICE_RENEW">Gia hạn gói dịch vụ (KT Lead / Admin duyệt)</option>
              <option value="SERVICE_CANCEL">Hủy / bỏ hủy gói (KT Lead / Admin duyệt)</option>
              <option value="INVOICE_PAYMENT">
                Thanh toán hóa đơn (Kỹ thuật phụ trách / Admin duyệt)
              </option>
            </select>
          </div>
        </div>

        {(type === 'OTHER' ||
          type === 'PROJECT_CANCEL' ||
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
          <CatalogServiceSection
            type={type}
            services={services}
            otherServices={otherServices}
            domainService={domainService}
            domainPackages={domainPackages}
            vendors={vendors}
            domainChoiceSelected={domainChoiceSelected}
            hasExistingDomain={hasExistingDomain}
            domainBaseName={domainBaseName}
            domainDuration={domainDuration}
            domainKeyword={domainKeyword}
            domainEntry={domainEntry}
            proposedProjectName={proposedProjectName}
            proposedDevFee={proposedDevFee}
            catalogItems={catalogItems}
            allCatalogPackages={allCatalogPackages}
            estimatedCatalogTotal={estimatedCatalogTotal}
            isDomainPackage={isDomainPackage}
            onChooseDomainMode={chooseDomainMode}
            onDomainNameChange={handleDomainNameChange}
            onDomainDurationChange={handleDomainDurationChange}
            onDomainKeywordChange={setDomainKeyword}
            onSelectDomainPackage={selectDomainPackage}
            onProposedDevFeeChange={setProposedDevFee}
            onCatalogItemsChange={setCatalogItems}
            onSyncDomainDuration={setDomainDuration}
          />
        )}

        {type === 'PROJECT_CANCEL' && selectedProject && (
          <ProjectCancelSection
            project={selectedProject}
            statusError={projectCancelStatusError}
            blockedItems={projectCancelBlockedItems}
          />
        )}

        {(type === 'SERVICE_RENEW' || type === 'SERVICE_CANCEL') && selectedProject && (
          <ServiceItemSelectionSection
            type={type}
            cancelAction={cancelAction}
            eligibleProjectItems={eligibleProjectItems}
            itemSelections={itemSelections}
            onCancelActionChange={setCancelAction}
            onItemSelectionsChange={setItemSelections}
          />
        )}

        {type === 'INVOICE_PAYMENT' && (
          <InvoicePaymentSection
            customerId={customerId}
            invoicesLoading={invoicesLoading}
            invoicesError={invoicesError}
            eligibleInvoices={eligibleInvoices}
            selectedInvoiceId={selectedInvoiceId}
            selectedInvoice={selectedInvoice}
            paymentMethod={paymentMethod}
            paymentAmount={paymentAmount}
            paymentPaidAt={paymentPaidAt}
            bankName={bankName}
            senderName={senderName}
            senderAccountLast4={senderAccountLast4}
            transactionRef={transactionRef}
            transferNote={transferNote}
            proofUrl={proofUrl}
            onSelectInvoice={handleSelectInvoice}
            onPaymentMethodChange={setPaymentMethod}
            onPaymentAmountChange={setPaymentAmount}
            onPaymentPaidAtChange={setPaymentPaidAt}
            onBankNameChange={setBankName}
            onSenderNameChange={setSenderName}
            onSenderAccountLast4Change={setSenderAccountLast4}
            onTransactionRefChange={setTransactionRef}
            onTransferNoteChange={setTransferNote}
            onProofUrlChange={setProofUrl}
          />
        )}

        {type === 'PROFILE_CHANGE' && activeProfile && (
          <ProfileChangeSection activeProfile={activeProfile} onUpdateField={updateField} />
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
          <button
            type="submit"
            disabled={submitting || !canSubmitProjectCancel}
            className="gap-1.5 btn btn-primary text-sm"
          >
            <IconPlus className="size-4 shrink-0" aria-hidden />
            <span>{submitting ? 'Đang tạo...' : 'Tạo ticket'}</span>
          </button>
        </div>
      </form>
    </FormModal>
  )
}
