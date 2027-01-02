import { Info, Plus as IconPlus, Trash2, X as IconX } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { usePermissions } from '../../hooks/usePermissions'
import { ticketService } from '../../services/ticketService'
import { useCustomerStore } from '../../stores/useCustomerStore'
import { useProjectStore } from '../../stores/useProjectStore'
import { useServiceStore } from '../../stores/useServiceStore'
import { useTicketStore } from '../../stores/useTicketStore'
import { useVendorStore } from '../../stores/useVendorStore'
import type { Customer, CustomerType } from '../../types/customer'
import type { ServicePackage } from '../../types/service'
import type {
  EligibleInvoiceForTicket,
  InvoicePaymentMethod,
  TicketType,
} from '../../types/ticket'
import { getApiErrorMessage } from '../../utils/apiError'
import { formatDate, formatVND } from '../../utils/format'
import { getActiveItemsBlockingProjectCancel } from '../../utils/ticket'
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

const toLocalDateTimeInput = (date = new Date()) => {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`
}

const isValidHttpUrl = (value: string) => {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

const makeAutoInvoiceTitle = (inv: EligibleInvoiceForTicket) =>
  inv.paymentKind === 'BALANCE'
    ? `Xác nhận thanh toán chênh lệch hóa đơn ${inv.invoiceNumber}`
    : `Xác nhận thanh toán hóa đơn ${inv.invoiceNumber}`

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
  const [catalogItems, setCatalogItems] = useState<
    Array<{ packageId: string; duration: number; packageName?: string }>
  >([])
  const [itemSelections, setItemSelections] = useState<Record<string, { checked: boolean; duration: number }>>({})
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
                Thanh toán hóa đơn (Kĩ thuật phụ trách / Admin duyệt)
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

        {type === 'PROJECT_CANCEL' && selectedProject && (
          <div className="space-y-2 rounded-xl border border-line bg-subtle/40 p-4 text-xs">
            <h3 className="text-xs font-semibold tracking-wider text-fg-soft uppercase">
              Điều kiện hủy dự án: {selectedProject.projectName}
            </h3>
            {projectCancelStatusError ? (
              <div role="alert" className="alert-error py-2 text-xs">
                {projectCancelStatusError}
              </div>
            ) : projectCancelBlockedItems.length > 0 ? (
              <div role="alert" className="alert-warning space-y-1.5 py-2.5 text-xs">
                <p className="font-semibold">
                  Chưa thể tạo yêu cầu hủy: còn {projectCancelBlockedItems.length} gói dịch vụ đang
                  hoạt động hoặc chưa hết hạn.
                </p>
                <ul className="list-inside list-disc space-y-0.5 text-fg-soft">
                  {projectCancelBlockedItems.map((item, idx) => (
                    <li key={item._id || idx}>{item.packageName}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-fg-soft">
                {selectedProject.status === 'DRAFT' ? (
                  <>
                    Dự án đang chờ thanh toán. Khi Admin duyệt ticket, dự án và các hóa đơn chưa
                    thanh toán sẽ chuyển sang <strong className="text-fg">Đã hủy</strong>.
                  </>
                ) : (
                  <>
                    Tất cả gói dịch vụ của dự án đã được hủy hoặc đã hết hạn. Khi Admin duyệt
                    ticket, dự án sẽ chuyển sang <strong className="text-fg">Đã hủy</strong> và hủy
                    các hóa đơn chưa thu (nếu có).
                  </>
                )}
              </div>
            )}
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

        {type === 'INVOICE_PAYMENT' && (
          <div className="space-y-4 rounded-xl border border-line bg-subtle/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold tracking-wider text-fg-soft uppercase">
                Hóa đơn &amp; thông tin thanh toán
              </h3>
              <span className="text-[11px] text-fg-muted">
                Duyệt xong sẽ tự đánh dấu đã thanh toán
              </span>
            </div>

            {!customerId ? (
              <p className="text-xs text-fg-muted">
                Vui lòng chọn khách hàng trước để tải danh sách hóa đơn cần thanh toán.
              </p>
            ) : invoicesLoading ? (
              <p className="text-xs text-fg-muted">Đang tải danh sách hóa đơn...</p>
            ) : invoicesError ? (
              <div role="alert" className="alert-error py-2 text-xs">
                {invoicesError}
              </div>
            ) : eligibleInvoices.length === 0 ? (
              <p className="text-xs text-fg-muted">
                Khách hàng này không còn hóa đơn chưa thanh toán hoặc khoản chênh lệch phải thu.
              </p>
            ) : (
              <div className="space-y-2">
                <p className="text-xs font-medium text-fg-soft">Chọn hóa đơn *</p>
                <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                  {eligibleInvoices.map((inv) => {
                    const disabled = Boolean(inv.pendingPaymentTicket)
                    const selected = selectedInvoiceId === inv._id
                    return (
                      <button
                        key={inv._id}
                        type="button"
                        disabled={disabled}
                        aria-pressed={selected}
                        onClick={() => handleSelectInvoice(inv)}
                        className={`flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left text-xs transition-colors ${
                          disabled
                            ? 'cursor-not-allowed border-line bg-subtle/60 opacity-65'
                            : selected
                              ? 'border-primary bg-primary/10 ring-1 ring-primary/35'
                              : 'border-line bg-surface hover:bg-hover/40'
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-fg">
                              {inv.invoiceNumber}
                            </span>
                            {inv.paymentKind === 'BALANCE' && (
                              <span className="rounded bg-warning/15 px-1.5 py-0.5 text-[11px] font-medium text-warning">
                                Thu chênh lệch
                              </span>
                            )}
                            {inv.paymentStatus === 'DRAFT' && (
                              <span className="rounded bg-primary/12 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                                Chờ kích hoạt dự án
                              </span>
                            )}
                            {inv.pendingPaymentTicket && (
                              <span className="rounded bg-subtle px-1.5 py-0.5 text-[11px] text-fg-muted">
                                Đang chờ ({inv.pendingPaymentTicket.ticketNumber})
                              </span>
                            )}
                          </div>
                          <div className="truncate text-fg-muted">
                            {inv.projectName} · Xuất ngày {formatDate(inv.issuedAt)}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="font-semibold text-fg tabular-nums">
                            {formatVND(inv.expectedAmount)}
                          </div>
                          {inv.paymentKind === 'BALANCE' && (
                            <div className="text-[11px] text-fg-muted tabular-nums">
                              Gốc: {formatVND(inv.total)}
                            </div>
                          )}
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {selectedInvoice && (
              <div className="space-y-3 border-t border-line pt-3">
                <div className="flex items-start gap-2 rounded-lg border border-line bg-surface/70 px-3 py-2 text-xs text-fg-soft">
                  <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  <span>
                    Tạm thời hệ thống chưa hỗ trợ tải lên ảnh biên lai. Hãy điền thông tin đối soát
                    khách gửi qua điện thoại / Zalo (hoặc dán link ảnh Drive nếu có).
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="ticket-pay-method">
                      Hình thức thanh toán
                    </label>
                    <select
                      id="ticket-pay-method"
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as InvoicePaymentMethod)}
                      className="field"
                    >
                      <option value="BANK_TRANSFER">Chuyển khoản ngân hàng</option>
                      <option value="CASH">Tiền mặt</option>
                      <option value="OTHER">Hình thức khác</option>
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor="ticket-pay-amount">
                      Số tiền khách báo đã chuyển (VNĐ) *
                    </label>
                    <input
                      id="ticket-pay-amount"
                      type="number"
                      min={1}
                      step={1}
                      value={paymentAmount}
                      onChange={(e) => setPaymentAmount(e.target.value)}
                      className="field tabular-nums"
                      required
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="ticket-pay-at">
                      Thời gian thanh toán *
                    </label>
                    <input
                      id="ticket-pay-at"
                      type="datetime-local"
                      value={paymentPaidAt}
                      onChange={(e) => setPaymentPaidAt(e.target.value)}
                      className="field"
                      required
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="ticket-pay-bank">
                      Ngân hàng / ví thanh toán
                    </label>
                    <input
                      id="ticket-pay-bank"
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      placeholder="VD: Vietcombank, MB Bank, MoMo..."
                      maxLength={120}
                      className="field"
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="ticket-pay-sender">
                      Tên người chuyển / chủ TK
                    </label>
                    <input
                      id="ticket-pay-sender"
                      value={senderName}
                      onChange={(e) => setSenderName(e.target.value)}
                      placeholder="VD: Nguyễn Văn A"
                      maxLength={120}
                      className="field"
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="ticket-pay-last4">
                      4 số cuối / số TK rút gọn
                    </label>
                    <input
                      id="ticket-pay-last4"
                      value={senderAccountLast4}
                      onChange={(e) => setSenderAccountLast4(e.target.value)}
                      placeholder="VD: 1234"
                      maxLength={30}
                      className="field"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="ticket-pay-ref">
                      Mã giao dịch / mã tham chiếu
                    </label>
                    <input
                      id="ticket-pay-ref"
                      value={transactionRef}
                      onChange={(e) => setTransactionRef(e.target.value)}
                      placeholder="VD: FT26363123456789"
                      maxLength={100}
                      className="field font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="ticket-pay-note">
                      Nội dung chuyển khoản
                    </label>
                    <input
                      id="ticket-pay-note"
                      value={transferNote}
                      onChange={(e) => setTransferNote(e.target.value)}
                      placeholder={`VD: Thanh toan ${selectedInvoice.invoiceNumber}`}
                      maxLength={300}
                      className="field"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="ticket-pay-proof">
                      Link biên lai / ảnh (không bắt buộc)
                    </label>
                    <input
                      id="ticket-pay-proof"
                      type="url"
                      value={proofUrl}
                      onChange={(e) => setProofUrl(e.target.value)}
                      placeholder="https://drive.google.com/..."
                      maxLength={500}
                      className="field"
                    />
                  </div>
                </div>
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
