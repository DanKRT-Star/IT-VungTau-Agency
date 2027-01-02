import { X as IconX } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useDraftItems } from '../../hooks/useDraftItems'
import { usePermissions } from '../../hooks/usePermissions'
import { useAuthStore } from '../../stores/useAuthStore'
import { useProjectStore } from '../../stores/useProjectStore'
import { useServiceStore } from '../../stores/useServiceStore'
import { useVendorStore } from '../../stores/useVendorStore'
import type { Project } from '../../types/project'
import type { ServiceTicketPayload, TicketItem } from '../../types/ticket'
import { formatVND } from '../../utils/format'
import { calcTotals, toServiceItemPayload } from '../../utils/projectDraft'
import { buildDraftItemsFromTicket } from '../../utils/ticketAutoFill'
import { FormModal } from '../ui/FormModal'
import { DraftItemsTable } from './draft/DraftItemsTable'
import { PackagePicker } from './draft/PackagePicker'
import { ApprovedTicketPicker } from '../Ticket/ApprovedTicketPicker'
import { TicketOverrideControl } from '../Ticket/TicketOverrideControl'

interface Props {
  project: Project
  initialTicketId?: string
  onClose: () => void
}

export function AddServiceItemsModal({ project, initialTicketId, onClose }: Props) {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin')
  const { canViewServices, canViewVendors, canViewSupporters } = usePermissions()
  const { services, fetchServices } = useServiceStore()
  const { vendors, fetchVendorsAndSupporters } = useVendorStore()
  const { addServiceItems, loading } = useProjectStore()

  useEffect(() => {
    if (canViewServices && services.length === 0) void fetchServices()
    if (canViewVendors && canViewSupporters && vendors.length === 0) {
      void fetchVendorsAndSupporters()
    }
  }, [
    canViewServices,
    canViewVendors,
    canViewSupporters,
    services.length,
    vendors.length,
    fetchServices,
    fetchVendorsAndSupporters,
  ])

  const { items, setItems, vendorOf, isAdded, addPackage, updateItem, removeItem } = useDraftItems()
  const [reason, setReason] = useState('')
  const [ticketId, setTicketId] = useState(initialTicketId ?? '')
  const [selectedTicket, setSelectedTicket] = useState<TicketItem | null>(null)
  const [ticketRequired, setTicketRequired] = useState(false)
  const [overrideTicket, setOverrideTicket] = useState(false)
  const [overrideReason, setOverrideReason] = useState('')
  const [autoFillWarning, setAutoFillWarning] = useState('')
  const [formError, setFormError] = useState('')

  const lockApprovedFields = Boolean(selectedTicket) && !(isAdmin && overrideTicket)

  const customerId =
    typeof project.customerId === 'object' && project.customerId !== null
      ? project.customerId._id
      : String(project.customerId || '')

  const handleSelectTicket = useCallback(
    (ticket: TicketItem | null) => {
      setSelectedTicket(ticket)
      setOverrideTicket(false)
      setOverrideReason('')
      setAutoFillWarning('')
      setFormError('')
      if (!ticket) return
      const payload = (ticket.payload ?? {}) as ServiceTicketPayload
      const { items: filled, missingNames } = buildDraftItemsFromTicket(
        payload.items,
        services,
        (vendorId) => vendorOf(vendorId).name
      )
      setItems(filled)
      if (missingNames.length > 0) {
        setAutoFillWarning(
          `Một số gói trong ticket không còn trong bảng giá: ${missingNames.join(', ')}.`
        )
      }
    },
    [services, vendorOf, setItems]
  )

  const displayItems = useMemo(
    () => items.map((i) => (i.vendorName ? i : { ...i, vendorName: vendorOf(i.vendorId).name })),
    [items, vendorOf]
  )

  const totals = useMemo(() => calcTotals(items, 0, 0, 0), [items])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setFormError('')

    if (items.length === 0) {
      setFormError('Vui lòng chọn ít nhất một gói dịch vụ để thêm.')
      return
    }
    if (items.some((i) => !i.startDate)) {
      setFormError('Vui lòng chọn ngày bắt đầu cho từng gói.')
      return
    }
    if (ticketRequired && !ticketId) {
      setFormError('Vui lòng chọn ticket thêm gói dịch vụ đã được duyệt.')
      return
    }
    if (isAdmin && selectedTicket && overrideTicket && !overrideReason.trim()) {
      setFormError('Vui lòng nhập lý do ghi đè thông tin đã duyệt trong ticket.')
      return
    }

    const updated = await addServiceItems(project._id, {
      items: items.map(toServiceItemPayload),
      reason: reason.trim() || undefined,
      ...(ticketId ? { ticketId } : {}),
      ...(isAdmin && selectedTicket && overrideTicket
        ? { overrideTicket: true, overrideReason: overrideReason.trim() }
        : {}),
    })
    if (updated) onClose()
    else setFormError(useProjectStore.getState().error || 'Không thể thêm gói dịch vụ mới')
  }

  return (
    <FormModal
      title={`Thêm gói mới cho dự án: ${project.projectName}`}
      description="Hệ thống sẽ xuất hóa đơn mới chờ thanh toán. Gói dịch vụ chỉ được thêm và bắt đầu tính hạn sau khi hóa đơn được thanh toán."
      onClose={onClose}
      maxWidth="max-w-5xl"
      busy={loading}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {formError && (
          <div role="alert" className="alert-error">
            {formError}
          </div>
        )}

        <ApprovedTicketPicker
          type="SERVICE_ADD"
          customerId={customerId}
          projectId={project._id}
          initialTicketId={initialTicketId}
          value={ticketId}
          onChange={setTicketId}
          onSelectTicket={handleSelectTicket}
          onRequiredChange={setTicketRequired}
          label="Bước 1: Ticket thêm gói dịch vụ đã duyệt"
          helperText="Chọn ticket để tự động điền danh sách gói và thời lượng."
        />

        {autoFillWarning && (
          <div role="status" className="alert-warning text-xs">
            {autoFillWarning}
          </div>
        )}

        {selectedTicket && (
          <TicketOverrideControl
            ticket={selectedTicket}
            isAdmin={isAdmin}
            overrideTicket={overrideTicket}
            overrideReason={overrideReason}
            onToggleOverride={setOverrideTicket}
            onChangeReason={setOverrideReason}
            lockedFieldsNote="danh sách gói và thời lượng"
          />
        )}

        {!lockApprovedFields && (
          <section className="space-y-3 rounded-xl border border-line bg-subtle/40 p-4">
            <h4 className="text-sm font-semibold text-fg">Chọn gói dịch vụ cần thêm</h4>
            <PackagePicker
              services={services}
              vendorNameOf={(vendorId) => vendorOf(vendorId).name}
              isAdded={isAdded}
              onAdd={(service, pkg, options) => addPackage(service, pkg, options)}
            />
          </section>
        )}

        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-fg-soft">
            Gói chuẩn bị thêm ({items.length})
          </h4>
          <DraftItemsTable
            items={displayItems}
            onUpdate={updateItem}
            onRemove={removeItem}
            lockItemEdits={lockApprovedFields}
            allowStartDateEdit={lockApprovedFields}
            emptyText="Chưa chọn gói mới nào."
          />
        </div>

        <div>
          <label htmlFor="add-items-reason" className="label">
            Ghi chú / Lý do thêm gói (không bắt buộc, lưu vào lịch sử dự án)
          </label>
          <input
            id="add-items-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="VD: Khách hàng yêu cầu mua thêm gói email doanh nghiệp"
            className="field"
          />
        </div>

        <footer className="sticky -bottom-px flex flex-wrap items-center justify-end gap-3 border-t border-line bg-surface pt-3">
          <div className="mr-auto flex flex-wrap items-center gap-4 text-xs text-fg-soft">
            <span>
              Tổng hóa đơn mới:{' '}
              <strong className="text-sm text-success tabular-nums">{formatVND(totals.grand)}</strong>
            </span>
            <span>
              Lợi nhuận dự kiến:{' '}
              <strong className="text-sm text-success tabular-nums">
                {formatVND(totals.profit)}
              </strong>
            </span>
          </div>
          <button type="button" onClick={onClose} disabled={loading} className="gap-1.5 btn btn-ghost text-sm">
            <IconX className="size-4 shrink-0" aria-hidden />
            <span>Hủy</span>
          </button>
          <button
            type="submit"
            disabled={loading || items.length === 0}
            className="btn btn-primary text-sm"
          >
            {loading ? 'Đang tạo hóa đơn...' : `Xuất hóa đơn thêm gói (${items.length})`}
          </button>
        </footer>
      </form>
    </FormModal>
  )
}
