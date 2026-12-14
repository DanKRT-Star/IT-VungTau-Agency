import { formatVND } from '../../../utils/format'
import { calcLine, periodLabel, type DraftItem } from '../../../utils/projectDraft'

interface Props {
  items: DraftItem[]
  onUpdate?: (uid: string, patch: Partial<DraftItem>) => void
  onRemove?: (uid: string) => void
  // Trả về lý do khóa (hiện ở tooltip) nếu dòng này không được bỏ; undefined = bỏ được
  lockReason?: (item: DraftItem) => string | undefined
  readOnly?: boolean
  emptyText?: string
}

// Bảng gói đã chọn: dùng chung cho form tạo (bước 3, 4) và form sửa
export function DraftItemsTable({
  items,
  onUpdate,
  onRemove,
  lockReason,
  readOnly = false,
  emptyText = 'Chưa chọn gói nào.',
}: Props) {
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
            return (
              <tr key={item.uid}>
                <td className="px-3 py-2">
                  <div className="font-semibold text-mist-100">
                    {item.serviceName} · {item.packageName}
                  </div>
                  <div className="text-mist-400">
                    {item.vendorName} · {formatVND(item.sellingPrice)}/{periodLabel(item.durationUnit)}
                  </div>
                </td>
                <td className="px-3 py-2">
                  {readOnly ? (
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
                  {readOnly ? (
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
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
