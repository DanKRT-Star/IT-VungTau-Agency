import { formatVND } from '../../../utils/format'
import type { DraftTotals } from '../../../utils/projectDraft'

interface Props {
  totals: DraftTotals
  websiteDevFee: number
  discount: number
  itemCount: number
  className?: string
}

// Bản xem trước: số chính thức do backend tính sau khi lưu
export function ProjectTotalsSummary({
  totals,
  websiteDevFee,
  discount,
  itemCount,
  className = '',
}: Props) {
  return (
    <div className={`space-y-1.5 rounded-xl bg-ink-900/60 p-4 text-sm ${className}`}>
      <Row label="Phí làm web" value={formatVND(websiteDevFee)} />
      <Row label={`Dịch vụ (${itemCount} gói)`} value={formatVND(totals.serviceTotal)} />
      <Row label="VAT dịch vụ" value={formatVND(totals.vatTotal)} />
      <Row label="Giảm giá" value={`- ${formatVND(discount)}`} />
      <p className="text-right text-xs text-mist-400">
        Giảm doanh thu chưa VAT: {formatVND(totals.discountExVat)} · Giảm VAT:{' '}
        {formatVND(totals.discountVat)}
      </p>
      <div className="flex justify-between border-t border-ink-700 pt-2 text-base font-bold text-mist-100">
        <span>Tổng cộng</span>
        <span className="text-rev tabular-nums">{formatVND(totals.grand)}</span>
      </div>
      <div className="flex justify-between text-sm font-semibold text-profit">
        <span>Lợi nhuận dự kiến</span>
        <span className="tabular-nums">{formatVND(totals.profit)}</span>
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-mist-300">
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  )
}
