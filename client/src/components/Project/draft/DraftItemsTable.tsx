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
  // Xóa lần gia hạn của gói (chỉ lần gần nhất). Có truyền thì mỗi lần gia hạn hiện nút xóa
  onDeleteRenewal?: (item: DraftItem, renewal: ProjectRenewal) => void
  busyRenewalId?: string | null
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
  readOnly = false,
  emptyText = 'Chưa chọn gói nào.',
}: Props) {
  const [confirmingRenewalId, setConfirmingRenewalId] = useState<string | null>(null)

  if (items.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-ink-700 px-3 py-6 text-center text-xs text-mist-400">
        {emptyText}
      </p>
    )
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-ink-700">
      <table className="w-full min-w-170 text-left text-xs">
        <thead className="bg-ink-900/60 text-mist-300">
          <tr>
            <th className="px-3 py-2 font-medium">Dịch vụ / Nhà cung cấp</th>
            <th className="px-3 py-2 font-medium">Thời lượng</th>
            <th className="px-3 py-2 font-medium">Bắt đầu</th>
            <th className="px-3 py-2 text-right font-medium">Thành tiền</th>
            <th className="px-3 py-2 text-right font-medium">VAT</th>
            {!readOnly && <th className="px-3 py-2" />}
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-700">
          {items.map((item) => {
            const line = calcLine(item)
            const locked = lockReason?.(item)
            const renewals = item.renewals ?? []
            // Gói đã gia hạn: thông tin gốc bị khóa cho tới khi xóa hết các lần gia hạn bên dưới
            const rowReadOnly = readOnly || renewals.length > 0
            return (
              <Fragment key={item.uid}>
                <tr>
                  <td className="px-3 py-2">
                    <div className="font-semibold text-mist-100">
                      {item.serviceName} · {item.packageName}
                    </div>
                    <div className="text-mist-400">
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
                        <span className="text-mist-400">{periodLabel(item.durationUnit)}</span>
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {rowReadOnly ? (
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
                  <td className="px-3 py-2 text-right font-medium text-mist-100 tabular-nums">
                    {formatVND(line.selling)}
                  </td>
                  <td className="px-3 py-2 text-right text-mist-400 tabular-nums">
                    {formatVND(line.vat)} ({item.vatRate}%)
                  </td>
                  {!readOnly && (
                    <td className="px-3 py-2 text-right">
                      {locked ? (
                        <span className="text-mist-400" title={locked}>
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
                    <tr key={renewalKey} className="bg-ink-900/40">
                      <td className="border-l-2 border-rev/40 py-2 pr-3 pl-6">
                        <div className="font-medium text-mist-100">
                          ↳ Gia hạn lần {index + 1} · {item.packageName}
                        </div>
                        <div className="text-mist-400">
                          Gia hạn ngày {formatDate(renewal.renewedAt)} · hết hạn mới{' '}
                          {formatDate(renewal.newEndDate)} · {formatVND(renewal.sellingPrice)}/
                          {periodLabel(renewal.durationUnit)}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        + {renewal.duration} {periodLabel(renewal.durationUnit)}
                      </td>
                      <td className="px-3 py-2 tabular-nums">{formatDate(periodStart)}</td>
                      <td className="px-3 py-2 text-right font-medium text-mist-100 tabular-nums">
                        {formatVND(line.selling)}
                      </td>
                      <td className="px-3 py-2 text-right text-mist-400 tabular-nums">
                        {formatVND(line.vat)} ({renewal.vatRate}%)
                      </td>
                      {!readOnly && (
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {!onDeleteRenewal || !renewal._id ? null : !isLatest ? (
                            <span
                              className="text-mist-400"
                              title="Hãy xóa các lần gia hạn sau trước"
                            >
                              —
                            </span>
                          ) : busy ? (
                            <span className="text-mist-400">Đang xóa...</span>
                          ) : confirming ? (
                            <span className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmingRenewalId(null)
                                  onDeleteRenewal(item, renewal)
                                }}
                                className="font-medium text-danger hover:underline"
                              >
                                Xác nhận xóa
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmingRenewalId(null)}
                                className="text-mist-300 hover:underline"
                              >
                                Hủy
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmingRenewalId(renewal._id ?? null)}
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