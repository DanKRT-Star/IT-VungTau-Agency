import { Fragment, useState } from 'react'
import type { ProjectRenewal } from '../../../types/project'
import { formatDate, formatVND } from '../../../utils/format'
import { calcLine, periodLabel, type DraftItem } from '../../../utils/projectDraft'

interface Props {
  items: DraftItem[]
  onUpdate?: (uid: string, patch: Partial<DraftItem>) => void
  onRemove?: (uid: string) => void
  // Trả về lý do khóa (hiện ở tooltip) nếu dòng này không được bỏ; undefined = bỏ được
  lockReason?: (item: DraftItem) => string | undefined
  // Xóa lần gia hạn của gói (chỉ lần gần nhất, chỉ Admin, bắt buộc lý do).
  onDeleteRenewal?: (item: DraftItem, renewal: ProjectRenewal, reason: string) => void
  busyRenewalId?: string | null
  // Khóa chỉnh sửa/bỏ dòng gói nhưng vẫn cho phép thao tác xóa gia hạn (nếu onDeleteRenewal được truyền)
  lockItemEdits?: boolean
  // Khi khóa do ticket: vẫn cho sửa ngày bắt đầu (trường vận hành)
  allowStartDateEdit?: boolean
  readOnly?: boolean
  emptyText?: string
}

// Bảng gói đã chọn: dùng chung cho form tạo (bước 3, 4) và form sửa
export function DraftItemsTable({
  items,
  onUpdate,
  onRemove,
  lockReason,
  onDeleteRenewal,
  busyRenewalId = null,
  lockItemEdits = false,
  allowStartDateEdit = false,
  readOnly = false,
  emptyText = 'Chưa chọn gói nào.',
}: Props) {
  const [confirmingRenewalId, setConfirmingRenewalId] = useState<string | null>(null)
  const [deleteReason, setDeleteReason] = useState('')

  if (items.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-line px-3 py-6 text-center text-xs text-fg-muted">
        {emptyText}
      </p>
    )
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="w-full min-w-170 text-left text-xs">
        <thead className="bg-subtle/60 text-fg-soft">
          <tr>
            <th className="px-3 py-2 font-medium">Dịch vụ / Nhà cung cấp</th>
            <th className="px-3 py-2 font-medium">Thời lượng</th>
            <th className="px-3 py-2 font-medium">Bắt đầu</th>
            <th className="px-3 py-2 text-right font-medium">Thành tiền</th>
            <th className="px-3 py-2 text-right font-medium">VAT</th>
            {!readOnly && <th className="px-3 py-2" />}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {items.map((item) => {
            const line = calcLine(item)
            const locked = lockReason?.(item)
            const renewals = item.renewals ?? []
            // Gói đã gia hạn hoặc dự án đã rời DRAFT: thông tin gốc bị khóa
            const rowReadOnly = readOnly || lockItemEdits || renewals.length > 0
            return (
              <Fragment key={item.uid}>
                <tr>
                  <td className="px-3 py-2">
                    <div className="font-semibold text-fg">
                      {item.serviceName} · {item.packageName}
                    </div>
                    <div className="text-fg-muted">
                      {item.vendorName} · {formatVND(item.sellingPrice)}/
                      {periodLabel(item.durationUnit)}
                    </div>
                    {!readOnly && renewals.length > 0 && (
                      <div className="mt-0.5 text-warning">
                        Đã khóa vì có gia hạn, xóa lần gia hạn bên dưới để sửa
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {rowReadOnly ? (
                      <span>
                        {item.duration} {periodLabel(item.durationUnit)}
                      </span>
                    ) : (
                      <div className="flex items-center gap-1">
                        <input
                          aria-label={`Thời lượng ${item.packageName}`}
                          type="number"
                          min={1}
                          value={item.duration}
                          onChange={(e) =>
                            onUpdate?.(item.uid, {
                              duration: Math.max(1, Math.floor(Number(e.target.value)) || 1),
                            })
                          }
                          className="field w-16 px-2 py-1"
                        />
                        <span className="text-fg-muted">{periodLabel(item.durationUnit)}</span>
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {rowReadOnly && !(allowStartDateEdit && !readOnly && renewals.length === 0) ? (
                      <span className="tabular-nums">{item.startDate}</span>
                    ) : (
                      <input
                        aria-label={`Ngày bắt đầu ${item.packageName}`}
                        type="date"
                        required
                        value={item.startDate}
                        onChange={(e) => onUpdate?.(item.uid, { startDate: e.target.value })}
                        className="field w-auto px-2 py-1"
                      />
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-medium text-fg tabular-nums">
                    {formatVND(line.selling)}
                  </td>
                  <td className="px-3 py-2 text-right text-fg-muted tabular-nums">
                    {formatVND(line.vat)} ({item.vatRate}%)
                  </td>
                  {!readOnly && (
                    <td className="px-3 py-2 text-right">
                      {lockItemEdits ? (
                        <span className="text-fg-muted" title="Đã khóa trên dự án không phải nháp">
                          —
                        </span>
                      ) : locked ? (
                        <span className="text-fg-muted" title={locked}>
                          {locked.length > 12 ? '—' : locked}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onRemove?.(item.uid)}
                          className="font-medium text-danger hover:underline"
                        >
                          Bỏ
                        </button>
                      )}
                    </td>
                  )}
                </tr>
                {renewals.map((renewal, index) => {
                  const renewalKey = renewal._id ?? `${item.uid}-renewal-${index}`
                  const isLatest = index === renewals.length - 1
                  const line = calcLine({
                    ...item,
                    duration: renewal.duration,
                    sellingPrice: renewal.sellingPrice,
                    vatRate: renewal.vatRate,
                  })
                  const periodStart =
                    renewal.previousEndDate &&
                    new Date(renewal.previousEndDate) > new Date(renewal.renewedAt)
                      ? renewal.previousEndDate
                      : renewal.renewedAt
                  const busy = busyRenewalId !== null && busyRenewalId === renewal._id
                  const confirming = confirmingRenewalId === renewal._id
                  return (
                    <tr key={renewalKey} className="bg-subtle/40">
                      <td className="border-l-2 border-success/40 py-2 pr-3 pl-6">
                        <div className="font-medium text-fg">
                          ↳ Gia hạn lần {index + 1} · {item.packageName}
                        </div>
                        <div className="text-fg-muted">
                          Gia hạn ngày {formatDate(renewal.renewedAt)} · hết hạn mới{' '}
                          {formatDate(renewal.newEndDate)} · {formatVND(renewal.sellingPrice)}/
                          {periodLabel(renewal.durationUnit)}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        + {renewal.duration} {periodLabel(renewal.durationUnit)}
                      </td>
                      <td className="px-3 py-2 tabular-nums">{formatDate(periodStart)}</td>
                      <td className="px-3 py-2 text-right font-medium text-fg tabular-nums">
                        {formatVND(line.selling)}
                      </td>
                      <td className="px-3 py-2 text-right text-fg-muted tabular-nums">
                        {formatVND(line.vat)} ({renewal.vatRate}%)
                      </td>
                      {!readOnly && (
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {!onDeleteRenewal || !renewal._id ? null : !isLatest ? (
                            <span
                              className="text-fg-muted"
                              title="Hãy xóa các lần gia hạn sau trước"
                            >
                              —
                            </span>
                          ) : busy ? (
                            <span className="text-fg-muted">Đang xóa...</span>
                          ) : confirming ? (
                            <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <input
                                type="text"
                                aria-label="Lý do xóa lần gia hạn"
                                value={deleteReason}
                                onChange={(e) => setDeleteReason(e.target.value)}
                                placeholder="Lý do nhập nhầm..."
                                className="field w-36 px-2 py-1 text-xs"
                              />
                              <button
                                type="button"
                                disabled={!deleteReason.trim()}
                                onClick={() => {
                                  const trimmed = deleteReason.trim()
                                  if (!trimmed) return
                                  setConfirmingRenewalId(null)
                                  setDeleteReason('')
                                  onDeleteRenewal(item, renewal, trimmed)
                                }}
                                className="font-medium text-danger hover:underline disabled:opacity-40"
                              >
                                Xác nhận xóa
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmingRenewalId(null)
                                  setDeleteReason('')
                                }}
                                className="text-fg-soft hover:underline"
                              >
                                Hủy
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmingRenewalId(renewal._id ?? null)
                                setDeleteReason('')
                              }}
                              className="font-medium text-danger hover:underline"
                            >
                              Xóa gia hạn
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  )
                })}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}