import { X as IconX } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useDraftItems } from '../../hooks/useDraftItems'
import { useProjectStore } from '../../stores/useProjectStore'
import { useServiceStore } from '../../stores/useServiceStore'
import { useVendorStore } from '../../stores/useVendorStore'
import type { Project } from '../../types/project'
import { formatVND } from '../../utils/format'
import { calcTotals, toServiceItemPayload } from '../../utils/projectDraft'
import { FormModal } from '../ui/FormModal'
import { DraftItemsTable } from './draft/DraftItemsTable'
import { PackagePicker } from './draft/PackagePicker'

interface Props {
  project: Project
  onClose: () => void
}

export function AddServiceItemsModal({ project, onClose }: Props) {
  const { services, fetchServices } = useServiceStore()
  const { vendors, fetchVendorsAndSupporters } = useVendorStore()
  const { addServiceItems, loading } = useProjectStore()

  useEffect(() => {
    if (services.length === 0) void fetchServices()
    if (vendors.length === 0) void fetchVendorsAndSupporters()
  }, [services.length, vendors.length, fetchServices, fetchVendorsAndSupporters])

  const { items, vendorOf, isAdded, addPackage, updateItem, removeItem } = useDraftItems()
  const [reason, setReason] = useState('')
  const [formError, setFormError] = useState('')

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

    const updated = await addServiceItems(project._id, {
      items: items.map(toServiceItemPayload),
      reason: reason.trim() || undefined,
    })
    if (updated) onClose()
    else setFormError(useProjectStore.getState().error || 'Không thể thêm gói dịch vụ mới')
  }

  return (
    <FormModal
      title={`Thêm gói mới cho dự án: ${project.projectName}`}
      description="Dùng khi khách hàng đăng ký thêm gói dịch vụ mới phát sinh sau khi tạo dự án. Hệ thống sẽ xuất hóa đơn mới và ghi nhận doanh thu tại thời điểm hiện tại."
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

        <section className="space-y-3 rounded-xl border border-line bg-subtle/40 p-4">
          <h4 className="text-sm font-semibold text-fg">Chọn gói dịch vụ cần thêm</h4>
          <PackagePicker
            services={services}
            vendorNameOf={(vendorId) => vendorOf(vendorId).name}
            isAdded={isAdded}
            onAdd={(service, pkg, options) => addPackage(service, pkg, options)}
          />
        </section>

        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-fg-soft">
            Gói chuẩn bị thêm ({items.length})
          </h4>
          <DraftItemsTable
            items={displayItems}
            onUpdate={updateItem}
            onRemove={removeItem}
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
            {loading ? 'Đang thêm...' : `Xác nhận thêm (${items.length})`}
          </button>
        </footer>
      </form>
    </FormModal>
  )
}
