import { useMemo, useState, type FormEvent } from 'react'
import { useServiceStore } from '../../stores/useServiceStore'
import { useProjectStore } from '../../stores/useProjectStore'
import { useDraftItems } from '../../hooks/useDraftItems'
import type { Project } from '../../types/project'
import {
  calcTotals,
  toServiceItemPayload,
  todayInput,
  validateDiscount,
  type DraftItem,
} from '../../utils/projectDraft'
import { FormModal } from '../ui/FormModal'
import { DraftItemsTable } from './draft/DraftItemsTable'
import { PackagePicker } from './draft/PackagePicker'
import { ProjectMoneyFields } from './draft/ProjectMoneyFields'
import { ProjectTotalsSummary } from './draft/ProjectTotalsSummary'

interface Props {
  project: Project
  onClose: () => void
}

const LOCK_REASON = 'Gói đã đăng ký: dùng "Hủy gói" ở trang chi tiết để giữ lịch sử'

function ProjectEditModalBody({ project, onClose }: Props) {
  const { services } = useServiceStore()
  const { updateProject, loading } = useProjectStore()

  // Chỉ dùng làm giá trị khởi tạo; danh sách gói sau đó do useDraftItems quản lý
  const initialItems = useMemo<DraftItem[]>(
    () =>
      (project.serviceItems ?? []).map((it, idx) => {
        const serviceId =
          typeof it.serviceId === 'object' && it.serviceId !== null
            ? it.serviceId._id
            : String(it.serviceId || '')
        const vendorId =
          typeof it.vendorId === 'object' && it.vendorId !== null
            ? it.vendorId
            : null
        return {
          uid: it._id || `init-${idx}`,
          existingId: it._id || null,
          existingEndDate: it.endDate,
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
          startDate: it.startDate ? new Date(it.startDate).toISOString().slice(0, 10) : todayInput(),
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )

  const { items, vendorOf, isAdded, addPackage, updateItem, removeItem } =
    useDraftItems(initialItems)

  // Tên NCC của các gói cũ: lấy lại từ danh mục nếu backend không populate
  const displayItems = useMemo(
    () =>
      items.map((i) => (i.vendorName ? i : { ...i, vendorName: vendorOf(i.vendorId).name })),
    [items, vendorOf]
  )

  const [projectName, setProjectName] = useState(project.projectName)
  const [money, setMoney] = useState({
    websiteDevFee: project.websiteDevFee ?? 0,
    websiteDevCost: project.websiteDevCost ?? 0,
    discount: project.discount ?? 0,
  })
  const [reason, setReason] = useState('')
  const [formError, setFormError] = useState('')

  const totals = useMemo(
    () => calcTotals(items, money.websiteDevFee, money.websiteDevCost, money.discount),
    [items, money]
  )

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setFormError('')

    const name = projectName.trim()
    if (!name) {
      setFormError('Vui lòng nhập tên dự án.')
      return
    }
    const discountError = validateDiscount(money.discount, totals.invoiceTotal)
    if (discountError) {
      setFormError(discountError)
      return
    }
    if (items.some((i) => !i.startDate)) {
      setFormError('Vui lòng chọn ngày bắt đầu cho từng gói.')
      return
    }

    // Không gửi status: trạng thái dự án chỉ đổi qua "Đổi trạng thái" (PATCH /:id/status)
    const updated = await updateProject(project._id, {
      projectName: name,
      ...money,
      serviceItems: items.map(toServiceItemPayload),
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
          <ProjectMoneyFields {...money} onChange={(patch) => setMoney((m) => ({ ...m, ...patch }))} />
        </div>

        <div>
          <label className="label">Lý do cập nhật (sẽ lưu vào lịch sử)</label>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="VD: Gia hạn dịch vụ, nâng cấp gói hosting, điều chỉnh giảm giá..."
            className="field"
          />
        </div>

        <section className="space-y-3 rounded-xl border border-ink-700 bg-ink-900/40 p-4">
          <h4 className="text-sm font-semibold text-mist-100">Thêm dịch vụ hoặc gói</h4>
          <PackagePicker
            services={services}
            vendorNameOf={(vendorId) => vendorOf(vendorId).name}
            isAdded={isAdded}
            onAdd={(service, pkg, options) => addPackage(service, pkg, options)}
          />
        </section>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="space-y-2">
            <h4 className="text-sm font-semibold text-mist-300">Gói đã chọn ({items.length})</h4>
            <DraftItemsTable
              items={displayItems}
              onUpdate={updateItem}
              onRemove={removeItem}
              lockReason={(item) => (item.existingId ? LOCK_REASON : undefined)}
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

        <div className="flex justify-end gap-2 border-t border-ink-700 pt-4">
          <button type="button" onClick={onClose} className="btn btn-ghost text-sm">
            Hủy
          </button>
          <button type="submit" disabled={loading} className="btn btn-primary text-sm">
            {loading ? 'Đang lưu...' : 'Lưu thay đổi'}
          </button>
        </div>
      </form>
    </FormModal>
  )
}

export function ProjectEditModal({ project, onClose }: Props) {
  return <ProjectEditModalBody key={project._id} project={project} onClose={onClose} />
}
