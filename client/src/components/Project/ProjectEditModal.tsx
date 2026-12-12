import { useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useServiceStore } from '../../stores/useServiceStore'
import { useVendorStore } from '../../stores/useVendorStore'
import { useProjectStore } from '../../stores/useProjectStore'
import type { Project, ProjectServiceItem } from '../../types/project'
import type { ServicePackage } from '../../types/service'
import { projectEditSchema } from '../../schemas/forms'
import { FormModal } from '../ui/FormModal'
import type { z } from 'zod'

type ProjectEditValues = z.infer<typeof projectEditSchema>

type ProjectStatus = Project['status']
type Period = ServicePackage['unitPeriod']

interface Props {
  project: Project
  onClose: () => void
}

interface DraftItem {
  uid: string
  existingId?: string | null
  existingStatus?: ProjectServiceItem['status']
  existingEndDate?: string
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

function ProjectEditModalBody({ project, onClose }: Props) {
  const { services } = useServiceStore()
  const { vendors } = useVendorStore()
  const { updateProject, loading } = useProjectStore()
  const nextUidRef = useRef(1)

  const resolveVendor = (vendorId: ServicePackage['vendorId']) => {
    if (typeof vendorId === 'object' && vendorId !== null) {
      return { id: vendorId._id, name: vendorId.name }
    }
    const found = vendors.find((v) => v._id === vendorId)
    return { id: String(vendorId || ''), name: found ? found.name : 'Không xác định' }
  }

  const initialDraftItems: DraftItem[] = useMemo(() => {
    if (!project.serviceItems?.length) return []
    return project.serviceItems.map((it, idx) => {
      const sid =
        typeof it.serviceId === 'object' && it.serviceId !== null
          ? it.serviceId._id
          : String(it.serviceId || '')
      const svc = services.find((s) => s._id === sid)
      const vendor = resolveVendor(it.vendorId)

      return {
        uid: it._id || `init-${idx}-${it.packageName || 'item'}`,
        existingId: it._id || null,
        existingStatus: it.status,
        existingEndDate: it.endDate,
        serviceId: sid,
        serviceName: svc?.name || 'Dịch vụ',
        vendorId: vendor.id,
        vendorName: vendor.name,
        packageId: it.packageId || null,
        packageName: it.packageName,
        duration: it.duration || 1,
        durationUnit: it.durationUnit || 'YEAR',
        costPrice: it.costPrice || 0,
        sellingPrice: it.sellingPrice || 0,
        vatRate: it.vatRate || 0,
        startDate: it.startDate
          ? new Date(it.startDate).toISOString().slice(0, 10)
          : new Date().toISOString().slice(0, 10),
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, services, vendors])

  const [formError, setFormError] = useState('')

  const [projectName, setProjectName] = useState(project.projectName)
  const [status, setStatus] = useState<ProjectStatus>(project.status)
  const [websiteDevFee, setWebsiteDevFee] = useState(project.websiteDevFee ?? 0)
  const [websiteDevCost, setWebsiteDevCost] = useState(project.websiteDevCost ?? 0)
  const [discount, setDiscount] = useState(project.discount ?? 0)
  const [defaultReason, setDefaultReason] = useState('')

  const [selectedServiceId, setSelectedServiceId] = useState('')
  const [period, setPeriod] = useState<Period>('YEAR')
  const [duration, setDuration] = useState(1)
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [keyword, setKeyword] = useState('')

  const [items, setItems] = useState<DraftItem[]>(initialDraftItems)
  const { register, handleSubmit, setValue } = useForm<ProjectEditValues>({
    resolver: zodResolver(projectEditSchema),
    defaultValues: {
      projectName,
      status,
      websiteDevFee,
      websiteDevCost,
      discount,
      defaultReason,
      selectedServiceId,
      period,
      duration,
      startDate,
      keyword,
      items,
    },
  })

  const otherServices = services

  const currentService = otherServices.find((s) => s._id === selectedServiceId)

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

  const isAdded = (pkg: ServicePackage) => {
    if (!pkg._id || !currentService) return false
    return items.some((i) => i.serviceId === currentService._id && i.packageId === pkg._id)
  }

  const handleProjectNameInputChange = (value: string) => {
    setProjectName(value)
    setValue('projectName', value)
    if (formError) setFormError('')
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

  const submitProject = async () => {
    setFormError('')

    if (discount < 0 || discount > totals.invoiceTotal) {
      setFormError('Giảm giá phải từ 0 và không được lớn hơn tổng hóa đơn.')
      return
    }

    const trimmedName = projectName.trim()

    const serviceItems: ProjectServiceItem[] = items.map((i) => ({
      ...(i.existingId ? { _id: i.existingId } : {}),
      ...(i.existingStatus ? { status: i.existingStatus } : {}),
      ...(i.existingEndDate ? { endDate: i.existingEndDate } : {}),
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

    const updated = await updateProject(project._id, {
      projectName: trimmedName,
      // Chỉ gửi khi người dùng đổi tay: tránh ghi đè trạng thái hệ thống vừa tự cập nhật
      ...(status !== project.status ? { status } : {}),
      websiteDevFee,
      websiteDevCost,
      discount,
      serviceItems,
      defaultReason: defaultReason.trim(),
    })
    if (updated) onClose()
    else setFormError(useProjectStore.getState().error || 'Không thể cập nhật dự án')
  }

  const hasItems = items.length > 0
  const hasExpiredItem = items.some((i) => i.existingStatus === 'EXPIRED')

  return (
    <FormModal
      title={`Cập nhật dự án: ${project.projectName}`}
      onClose={onClose}
      maxWidth="max-w-6xl"
    >
    <form onSubmit={handleSubmit(submitProject)} className="space-y-4">
      {formError && (
        <div role="alert" className="alert-error">
          {formError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div>
          <label className="label">Trạng thái dự án</label>
          <select
            value={status}
            {...register('status', {
              onChange: (event) => setStatus(event.target.value as ProjectStatus),
            })}
            className="field"
          >
            <option value="DRAFT">Nháp (DRAFT)</option>
            <option value="ACTIVE">Hoạt động (ACTIVE)</option>
            <option value="PAUSED">Tạm dừng (PAUSED)</option>
            <option value="COMPLETED">Hoàn thành (COMPLETED)</option>
            <option value="CANCELLED">Hủy (CANCELLED)</option>
          </select>
          {hasExpiredItem && ['ACTIVE', 'PAUSED'].includes(status) && (
            <p className="mt-1 text-[11px] text-warning">
              Có gói đã hết hạn: dự án sẽ tự tạm dừng cho đến khi các gói đó được gia hạn hoặc hủy.
            </p>
          )}
        </div>
        <div>
          <label className="label">Tên dự án website</label>
          <input
            required
            placeholder="Tên dự án website"
            value={projectName}
            {...register('projectName', {
              onChange: (event) => handleProjectNameInputChange(event.target.value),
            })}
            className="field"
          />
        </div>
        <div>
          <label className="label">Phí làm web (VND)</label>
          <input type="number" min={0} value={websiteDevFee} {...register('websiteDevFee', { valueAsNumber: true, onChange: (event) => setWebsiteDevFee(Number(event.target.value)) })} className="field" />
        </div>
        <div>
          <label className="label">Chi phí làm web (VND)</label>
          <input type="number" min={0} value={websiteDevCost} {...register('websiteDevCost', { valueAsNumber: true, onChange: (event) => setWebsiteDevCost(Number(event.target.value)) })} className="field" />
        </div>
        <div>
          <label className="label">Giảm giá (VND)</label>
          <input type="number" min={0} value={discount} {...register('discount', { valueAsNumber: true, onChange: (event) => setDiscount(Number(event.target.value)) })} className="field" />
        </div>
      </div>

      <div>
        <label className="label">Lý do cập nhật (sẽ lưu vào lịch sử)</label>
        <input
          placeholder="VD: Gia hạn dịch vụ, nâng cấp gói hosting, điều chỉnh giảm giá..."
          value={defaultReason}
          {...register('defaultReason', {
            onChange: (event) => setDefaultReason(event.target.value),
          })}
          className="field"
        />
      </div>

      {/* KHU 2: CHỌN CÁC DỊCH VỤ KHÁC */}
      <div className="space-y-3 rounded bg-ink-900/60 p-3">
        <h4 className="text-sm font-semibold text-mist-100">Thêm dịch vụ hoặc gói</h4>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="label">
              Loại dịch vụ
            </label>
            <select
              value={selectedServiceId}
              {...register('selectedServiceId', {
                onChange: (event) => {
                  setSelectedServiceId(event.target.value)
                  setKeyword('')
                  setValue('keyword', '')
                },
              })}
              className="field"
            >
              <option value="">-- Loại dịch vụ --</option>
              {otherServices.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="label">Thuê theo</label>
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
              Thời lượng ({periodLabel(period)})
            </label>
            <input
              type="number"
              min={1}
              value={duration}
              {...register('duration', {
                valueAsNumber: true,
                onChange: (event) => setDuration(Math.max(1, Number(event.target.value))),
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
              value={startDate}
              {...register('startDate', {
                onChange: (event) => setStartDate(event.target.value),
              })}
              className="field"
            />
          </div>
        </div>

        {!currentService ? (
          <p className="py-2 text-center text-xs text-mist-400">
            Chọn loại dịch vụ để xem danh sách nhà cung cấp.
          </p>
        ) : (
          <div className="space-y-2">
            <input
              value={keyword}
              {...register('keyword', {
                onChange: (event) => setKeyword(event.target.value),
              })}
              placeholder="Tìm theo tên nhà cung cấp hoặc tên gói..."
              className="field"
            />

            {filteredPackages.length === 0 ? (
              <p className="py-2 text-center text-xs text-mist-400">
                Không có gói nào thuê theo {periodLabel(period)} cho dịch vụ này.
              </p>
            ) : (
              <div className="grid max-h-64 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                {filteredPackages.map((pkg, idx) => {
                  const added = isAdded(pkg)
                  return (
                    <button
                      key={pkg._id || idx}
                      type="button"
                      disabled={added}
                      onClick={() => handleAddOtherItem(pkg)}
                      className={`space-y-1.5 rounded border bg-ink-900/60 p-3 text-left text-xs transition ${
                        added
                          ? 'cursor-not-allowed border-profit/40 bg-profit/10'
                          : 'hover:border-warning/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate rounded bg-rev-hover px-2 py-0.5 font-semibold text-white">
                          {resolveVendor(pkg.vendorId).name}
                        </span>
                        {added && (
                          <span className="shrink-0 font-medium text-profit">
                            Đã thêm
                          </span>
                        )}
                      </div>
                      <div className="truncate text-sm font-bold text-mist-100">
                        {pkg.packageName}
                      </div>
                      <div className="flex justify-between text-mist-400">
                        <span>Giá bán / {periodLabel(pkg.unitPeriod)}</span>
                        <span className="font-bold text-rev">
                          {formatVND(pkg.sellingPrice)}
                        </span>
                      </div>
                      <div className="flex justify-between text-mist-400">
                        <span>VAT {pkg.vatRate}%</span>
                        <span>Vốn {formatVND(pkg.costPrice)}</span>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Gói đã chọn + Tổng tiền */}
      <div
        className={`grid grid-cols-1 gap-4 ${
          hasItems ? 'lg:grid-cols-[minmax(0,1fr)_20rem]' : ''
        }`}
      >
        {hasItems && (
          <div className="relative min-h-0">
            <div className="max-h-80 space-y-2 overflow-y-auto rounded border p-2 lg:absolute lg:inset-0 lg:max-h-none">
              <h4 className="px-1 text-sm font-semibold text-mist-300">
                Gói đã chọn ({items.length})
              </h4>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-ink-900/60 text-mist-300">
                    <tr>
                      <th className="px-3 py-2">Dịch vụ / Nhà cung cấp</th>
                      <th className="px-3 py-2">Thời lượng</th>
                      <th className="px-3 py-2">Bắt đầu</th>
                      <th className="px-3 py-2 text-right">Thành tiền</th>
                      <th className="px-3 py-2 text-right">VAT</th>
                      <th className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {items.map((i) => {
                      const line = calcLine(i)
                      return (
                        <tr key={i.uid}>
                          <td className="px-3 py-2">
                            <div className="font-semibold text-mist-100">
                              {i.serviceName} · {i.packageName}
                            </div>
                            <div className="text-mist-400">
                              {i.vendorName} · {formatVND(i.sellingPrice)}/
                              {periodLabel(i.durationUnit)}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min={1}
                                value={i.duration}
                                {...register(`items.${i.uid}.duration`, {
                                  valueAsNumber: true,
                                  onChange: (event) =>
                                    updateItem(i.uid, {
                                      duration: Math.max(1, Number(event.target.value)),
                                    }),
                                })}
                                className="field w-16 px-2 py-1"
                              />
                              <span className="text-mist-400">
                                {periodLabel(i.durationUnit)}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="date"
                              value={i.startDate}
                              {...register(`items.${i.uid}.startDate`, {
                                onChange: (event) =>
                                  updateItem(i.uid, { startDate: event.target.value }),
                              })}
                              className="field w-auto px-2 py-1"
                            />
                          </td>
                          <td className="px-3 py-2 text-right font-medium text-mist-100">
                            {formatVND(line.selling)}
                          </td>
                          <td className="px-3 py-2 text-right text-mist-400">
                            {formatVND(line.vat)} ({i.vatRate}%)
                          </td>
                          <td className="px-3 py-2 text-right">
                            {i.existingId ? (
                              // Gói đã đăng ký không xóa ở đây để giữ lịch sử: dùng "Hủy gói" ở trang chi tiết
                              <span
                                className="text-mist-400"
                                title="Gói đã đăng ký: dùng Hủy gói ở trang chi tiết để giữ lịch sử"
                              >
                                —
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setItems((prev) => prev.filter((x) => x.uid !== i.uid))
                                }
                                className="font-medium text-danger hover:underline"
                              >
                                Bỏ
                              </button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        <div
          className={`space-y-1.5 rounded bg-ink-900/60 p-4 text-sm ${
            hasItems ? 'lg:min-h-56' : ''
          }`}
        >
          <div className="flex justify-between text-mist-300">
            <span>Phí làm web</span>
            <span>{formatVND(websiteDevFee)}</span>
          </div>
          <div className="flex justify-between text-mist-300">
            <span>Dịch vụ ({items.length} gói)</span>
            <span>{formatVND(totals.serviceTotal)}</span>
          </div>
          <div className="flex justify-between text-mist-300">
            <span>VAT dịch vụ</span>
            <span>{formatVND(totals.vatTotal)}</span>
          </div>
          <div className="flex justify-between text-mist-300">
            <span>Giảm giá</span>
            <span>- {formatVND(discount)}</span>
          </div>
          <p className="text-right text-xs text-mist-400">
            Giảm doanh thu chưa VAT: {formatVND(totals.discountExVat)} · Giảm VAT: {formatVND(totals.discountVat)}
          </p>
          <div className="flex justify-between border-t pt-2 text-base font-bold text-mist-100">
            <span>Tổng cộng</span>
            <span className="text-rev">{formatVND(totals.grand)}</span>
          </div>
          <div className="flex justify-between text-sm font-semibold text-profit">
            <span>Lợi nhuận dự kiến</span>
            <span>{formatVND(totals.profit)}</span>
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onClose}
          className="btn btn-ghost text-sm"
        >
          Hủy
        </button>
        <button
          type="submit"
          disabled={loading}
          className="btn btn-primary text-sm"
        >
          {loading ? 'Đang lưu...' : 'Lưu Thay Đổi'}
        </button>
      </div>
    </form>
    </FormModal>
  )
}


export function ProjectEditModal({ project, onClose }: Props) {
  return <ProjectEditModalBody key={project._id} project={project} onClose={onClose} />
}