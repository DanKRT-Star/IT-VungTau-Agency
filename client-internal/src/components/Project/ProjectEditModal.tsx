import { Save as IconSave, X as IconX } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuthStore } from '../../stores/useAuthStore'
import { useServiceStore } from '../../stores/useServiceStore'
import { useProjectStore } from '../../stores/useProjectStore'
import { useStaffStore } from '../../stores/useStaffStore'
import { useVendorStore } from '../../stores/useVendorStore'
import { useDraftItems } from '../../hooks/useDraftItems'
import type { Project, ProjectRenewal } from '../../types/project'
import {
  calcTotals,
  toServiceItemPayload,
  todayInput,
  toVnDateInput,
  validateDiscount,
  type DraftItem,
} from '../../utils/projectDraft'
import { FormModal } from '../ui/FormModal'
import { DraftItemsTable } from './draft/DraftItemsTable'
import { PackagePicker } from './draft/PackagePicker'
import { ProjectMoneyFields } from './draft/ProjectMoneyFields'
import { ProjectTotalsSummary } from './draft/ProjectTotalsSummary'
import { useCustomerStore } from '../../stores/useCustomerStore'
import { SearchableSelect } from '../ui/SearchAbleSelect'
import { usePermissions } from '../../hooks/usePermissions'
import { PERM } from '../../utils/permissions'

interface Props {
  project: Project
  onClose: () => void
}

function ProjectEditModalBody({ project, onClose }: Props) {
  const isDraft = project.status === 'DRAFT'
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin')
  const {
    canAssignLead,
    canViewStaff,
    canViewCustomers,
    canViewServices,
    canViewVendors,
    canViewSupporters,
  } = usePermissions()
  const { services, fetchServices } = useServiceStore()
  const { vendors, fetchVendorsAndSupporters } = useVendorStore()
  const { updateProject, removeItemRenewal, loading } = useProjectStore()
  const { customers, fetchCustomers } = useCustomerStore()
  const { staffAccounts, fetchStaffAccounts } = useStaffStore()

  useEffect(() => {
    if (canViewCustomers && customers.length === 0) void fetchCustomers()
    if (canViewServices && services.length === 0) void fetchServices()
    if (canViewVendors && canViewSupporters && vendors.length === 0) {
      void fetchVendorsAndSupporters()
    }
    if (canAssignLead && canViewStaff && staffAccounts.length === 0) void fetchStaffAccounts()
  }, [
    canAssignLead,
    canViewStaff,
    canViewCustomers,
    canViewServices,
    canViewVendors,
    canViewSupporters,
    customers.length,
    services.length,
    vendors.length,
    staffAccounts.length,
    fetchCustomers,
    fetchServices,
    fetchVendorsAndSupporters,
    fetchStaffAccounts,
  ])

  const originalCustomerId =
    typeof project.customerId === 'object' && project.customerId !== null
      ? project.customerId._id
      : String(project.customerId || '')
  const [customerId, setCustomerId] = useState(originalCustomerId)

  const originalLeadId =
    typeof project.leadId === 'object' && project.leadId !== null
      ? project.leadId._id
      : String(project.leadId || '')
  const [leadId, setLeadId] = useState(originalLeadId)

  const pmSelectOptions = useMemo(() => {
    const options = staffAccounts
      .filter(
        (a) => a.isActive && (a.canBeLead ?? a.permissions?.includes(PERM.projectLead) ?? false)
      )
      .map((pm) => ({
        value: pm._id,
        label: pm.displayName,
        subLabel: pm.email || undefined,
        keywords: pm.username || undefined,
      }))
    if (
      originalLeadId &&
      !options.some((o) => o.value === originalLeadId) &&
      typeof project.leadId === 'object' &&
      project.leadId !== null
    ) {
      options.unshift({
        value: originalLeadId,
        label: project.leadId.displayName,
        subLabel: project.leadId.email || '',
        keywords: project.leadId.username || '',
      })
    }
    return options
  }, [staffAccounts, originalLeadId, project.leadId])

  const customerSelectOptions = useMemo(() => {
    const options = customers.map((c) => ({ value: c._id, label: c.fullName, subLabel: c.phone }))
    if (
      originalCustomerId &&
      !options.some((o) => o.value === originalCustomerId) &&
      typeof project.customerId === 'object' &&
      project.customerId !== null
    ) {
      options.unshift({
        value: originalCustomerId,
        label: project.customerId.fullName,
        subLabel: project.customerId.phone,
      })
    }
    return options
  }, [customers, originalCustomerId, project.customerId])

  // Chỉ dùng làm giá trị khởi tạo; danh sách gói sau đó do useDraftItems quản lý
  const initialItems = useMemo<DraftItem[]>(
    () =>
      (project.serviceItems ?? []).map((it, idx) => {
        const serviceId =
          typeof it.serviceId === 'object' && it.serviceId !== null
            ? it.serviceId._id
            : String(it.serviceId || '')
        const vendorId =
          typeof it.vendorId === 'object' && it.vendorId !== null ? it.vendorId : null
        return {
          uid: it._id || `init-${idx}`,
          existingId: it._id || null,
          existingEndDate: it.endDate,
          existingStartDate: it.startDate || undefined,
          hasRenewals: (it.renewals?.length ?? 0) > 0,
          renewals: it.renewals ?? [],
          isInitial: it.isInitial !== false,
          serviceId,
          serviceName: services.find((s) => s._id === serviceId)?.name || 'Dịch vụ',
          vendorId: vendorId ? vendorId._id : String(it.vendorId || ''),
          vendorName: vendorId ? vendorId.name : '',
          packageId: it.packageId || null,
          packageName: it.packageName,
          duration: it.duration || 1,
          durationUnit: it.durationUnit || 'YEAR',
          costPrice: it.costPrice || 0,
          sellingPrice: it.sellingPrice || 0,
          vatRate: it.vatRate || 0,
          startDate: it.startDate ? toVnDateInput(it.startDate) : todayInput(),
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )

  const { items, vendorOf, isAdded, addPackage, updateItem, removeItem } =
    useDraftItems(initialItems)

  // Tên NCC và tên dịch vụ của các gói cũ: cập nhật động khi danh mục tải xong
  const displayItems = useMemo(
    () =>
      items.map((i) => ({
        ...i,
        vendorName: i.vendorName || vendorOf(i.vendorId).name,
        serviceName:
          i.serviceName && i.serviceName !== 'Dịch vụ'
            ? i.serviceName
            : (services.find((s) => s._id === i.serviceId)?.name || i.serviceName || 'Dịch vụ'),
      })),
    [items, vendorOf, services]
  )

  const [projectName, setProjectName] = useState(project.projectName)
  const originalMoney = {
    websiteDevFee: project.websiteDevFee ?? 0,
    websiteDevCost: project.websiteDevCost ?? 0,
    discount: project.discount ?? 0,
  }
  const [money, setMoney] = useState(originalMoney)
  const [reason, setReason] = useState('')
  const [formError, setFormError] = useState('')

  const moneyLocked = !isDraft && !isAdmin
  const moneyChanged =
    money.websiteDevFee !== originalMoney.websiteDevFee ||
    money.websiteDevCost !== originalMoney.websiteDevCost ||
    money.discount !== originalMoney.discount
  const requireMoneyReason = !isDraft && isAdmin && moneyChanged

  const totals = useMemo(
    () => calcTotals(items, money.websiteDevFee, money.websiteDevCost, money.discount),
    [items, money]
  )

  const [busyRenewalId, setBusyRenewalId] = useState<string | null>(null)

  // Xóa lần gia hạn có hiệu lực ngay trên server (chỉ Admin, bắt buộc lý do).
  const handleDeleteRenewal = async (
    item: DraftItem,
    renewal: ProjectRenewal,
    deleteReason: string
  ) => {
    if (!item.existingId || !renewal._id) return
    setFormError('')
    setBusyRenewalId(renewal._id)
    const updated = await removeItemRenewal(project._id, item.existingId, renewal._id, {
      reason: deleteReason,
    })
    setBusyRenewalId(null)
    if (!updated) {
      setFormError(useProjectStore.getState().error || 'Không thể xóa lần gia hạn')
      return
    }
    const refreshed = updated.serviceItems?.find((it) => it._id === item.existingId)
    updateItem(item.uid, {
      renewals: refreshed?.renewals ?? [],
      hasRenewals: (refreshed?.renewals?.length ?? 0) > 0,
      existingEndDate: refreshed?.endDate,
    })
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setFormError('')

    const name = projectName.trim()
    if (!name) {
      setFormError('Vui lòng nhập tên dự án.')
      return
    }

    if (!customerId) {
      setFormError('Vui lòng chọn khách hàng.')
      return
    }

    const discountError = validateDiscount(money.discount, totals.initialInvoiceTotal)
    if (discountError) {
      setFormError(discountError)
      return
    }
    if (items.some((i) => !i.startDate)) {
      setFormError('Vui lòng chọn ngày bắt đầu cho từng gói.')
      return
    }
    if (requireMoneyReason && !reason.trim()) {
      setFormError('Vui lòng nhập lý do khi điều chỉnh phí làm web, giá vốn hoặc giảm giá.')
      return
    }

    const moneyPatch = {
      ...(isDraft || money.websiteDevFee !== originalMoney.websiteDevFee
        ? { websiteDevFee: money.websiteDevFee }
        : {}),
      ...(isDraft || money.websiteDevCost !== originalMoney.websiteDevCost
        ? { websiteDevCost: money.websiteDevCost }
        : {}),
      ...(isDraft || money.discount !== originalMoney.discount ? { discount: money.discount } : {}),
    }

    // Không gửi status; với dự án không còn DRAFT thì không gửi serviceItems (đã khóa trên backend)
    // và chỉ gửi các trường tiền khi có thay đổi (chỉ admin mới được sửa sau DRAFT)
    const updated = await updateProject(project._id, {
      projectName: name,
      ...(customerId !== originalCustomerId ? { customerId } : {}),
      ...(canAssignLead && leadId !== originalLeadId ? { leadId: leadId || null } : {}),
      ...moneyPatch,
      ...(isDraft ? { serviceItems: items.map(toServiceItemPayload) } : {}),
      defaultReason: reason.trim(),
    })
    if (updated) onClose()
    else setFormError(useProjectStore.getState().error || 'Không thể cập nhật dự án')
  }

  return (
    <FormModal
      title={`Cập nhật dự án: ${project.projectName}`}
      onClose={onClose}
      maxWidth="max-w-6xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-xl border border-line bg-subtle/50 px-3.5 py-2.5 text-xs text-fg-soft">
          Chế độ chỉnh sửa thông tin nhập nhầm: hóa đơn đi kèm và bản sao sổ cái thay thế sẽ được
          cập nhật theo thông tin mới (giữ nguyên ngày phát sinh gốc). Nếu khách hàng đăng ký thêm
          gói mới phát sinh sau này, hãy dùng nút{' '}
          <strong className="text-fg">Thêm gói mới</strong> ở trang chi tiết dự án.
        </div>

        {formError && (
          <div role="alert" className="alert-error">
            {formError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="label">Tên dự án website</label>
            <input
              required
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              className="field"
            />
          </div>

          <div className="space-y-2">
            <label className="label">Khách hàng</label>
            <SearchableSelect
              ariaLabel="Khách hàng"
              placeholder="Tìm tên, SĐT hoặc email khách hàng..."
              emptyOptionLabel="-- Chọn khách hàng --"
              options={customerSelectOptions}
              value={customerId}
              onChange={(val) => setCustomerId(val)}
            />
            {customerId !== originalCustomerId && (
              <p className="text-xs text-warning">
                Dự án sẽ chuyển sang khách hàng mới. Hóa đơn đi kèm và bản sao sổ cái thay thế sẽ
                được cập nhật theo khách hàng mới.
              </p>
            )}
          </div>

          <ProjectMoneyFields
            {...money}
            disabled={moneyLocked}
            hint={
              moneyLocked
                ? 'Dự án đã rời trạng thái nháp; chỉ quản trị viên được điều chỉnh phí, giá vốn hoặc giảm giá.'
                : undefined
            }
            onChange={(patch) => setMoney((m) => ({ ...m, ...patch }))}
          />
        </div>

        {canAssignLead && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Kĩ thuật phụ trách</label>
              <SearchableSelect
                ariaLabel="Kĩ thuật phụ trách"
                placeholder="Tìm tên hoặc username kĩ thuật phụ trách..."
                emptyOptionLabel="-- Chưa gán kĩ thuật phụ trách --"
                options={pmSelectOptions}
                value={leadId}
                onChange={(val) => setLeadId(val)}
              />
            </div>
            <div>
              <label className="label">
                {requireMoneyReason
                  ? 'Lý do điều chỉnh (bắt buộc khi sửa phí/giảm giá)'
                  : 'Lý do cập nhật (sẽ lưu vào lịch sử)'}
              </label>
              <input
                required={requireMoneyReason}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="VD: Sửa thông tin khách hàng, sửa phí làm web, điều chỉnh giảm giá..."
                className="field"
              />
            </div>
          </div>
        )}

        {!canAssignLead && (
          <div>
            <label className="label">
              {requireMoneyReason
                ? 'Lý do điều chỉnh (bắt buộc khi sửa phí/giảm giá)'
                : 'Lý do cập nhật (sẽ lưu vào lịch sử)'}
            </label>
            <input
              required={requireMoneyReason}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="VD: Sửa thông tin khách hàng, sửa phí làm web, điều chỉnh giảm giá..."
              className="field"
            />
          </div>
        )}

        {isDraft ? (
          <section className="space-y-3 rounded-xl border border-line bg-subtle/40 p-4">
            <h4 className="text-sm font-semibold text-fg">
              Bổ sung gói bị thiếu khi tạo dự án
            </h4>
            <PackagePicker
              services={services}
              vendorNameOf={(vendorId) => vendorOf(vendorId).name}
              isAdded={isAdded}
              onAdd={(service, pkg, options) => addPackage(service, pkg, options)}
            />
          </section>
        ) : (
          <div className="alert-warning text-xs">
            Dự án không còn ở trạng thái nháp nên không thể thêm, bỏ hoặc sửa gói dịch vụ tại đây.
            Vui lòng dùng chức năng Thêm / Gia hạn / Hủy gói (hoặc{' '}
            <Link to="/tickets" className="font-semibold underline">
              tạo ticket dịch vụ
            </Link>
            ).{isAdmin ? ' Quản trị viên vẫn có thể xóa lần gia hạn nhập nhầm bên dưới (bắt buộc nhập lý do).' : ''}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="space-y-2">
            <h4 className="text-sm font-semibold text-fg-soft">Gói đã chọn ({items.length})</h4>
            <DraftItemsTable
              items={displayItems}
              onUpdate={isDraft ? updateItem : undefined}
              onRemove={isDraft ? removeItem : undefined}
              lockItemEdits={!isDraft}
              onDeleteRenewal={isAdmin ? handleDeleteRenewal : undefined}
              busyRenewalId={busyRenewalId}
              lockReason={(item) =>
                item.hasRenewals ? 'Gói đã có lịch sử gia hạn, không thể bỏ' : undefined
              }
            />
          </div>
          <ProjectTotalsSummary
            totals={totals}
            websiteDevFee={money.websiteDevFee}
            discount={money.discount}
            itemCount={items.length}
            className="self-start"
          />
        </div>

        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <button type="button" onClick={onClose} className="gap-1.5 btn btn-ghost text-sm">
            <IconX className="size-4 shrink-0" aria-hidden />
            <span>Hủy</span>
          </button>
          <button type="submit" disabled={loading} className="gap-1.5 btn btn-primary text-sm" title={loading ? 'Đang lưu...' : 'Lưu thay đổi'}>
            <IconSave className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">{loading ? 'Đang lưu...' : 'Lưu thay đổi'}</span>
          </button>
        </div>
      </form>
    </FormModal>
  )
}

export function ProjectEditModal({ project, onClose }: Props) {
  return <ProjectEditModalBody key={project._id} project={project} onClose={onClose} />
}