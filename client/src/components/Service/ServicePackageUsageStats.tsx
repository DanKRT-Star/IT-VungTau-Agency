import { formatVND } from '../../utils/format'

export interface PackageUsageSummary {
  usingProjects: number
  runningItems: number
  usingCustomers: number
  sold: number
  renewals: number
  soldPeriods: number
  revenue: number
  profit: number
  margin: number
  expiring30: number
  expired: number
  cancelled: number
}

interface Props {
  stats: PackageUsageSummary
  unitText: string
}

export function ServicePackageUsageStats({ stats, unitText }: Props) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <div className="surface p-4 text-mist-100">
        <p className="text-xs font-medium text-mist-100">Đang sử dụng</p>
        <p className="mt-1.5 text-2xl font-semibold tracking-tight text-mist-100 tabular-nums">
          {stats.usingProjects} dự án
        </p>
        <p className="mt-1.5 text-[11px] leading-relaxed text-mist-300 tabular-nums">
          {stats.runningItems} gói đang chạy · {stats.usingCustomers} khách hàng
        </p>
      </div>

      <div className="surface p-4 text-mist-100">
        <p className="text-xs font-medium text-mist-100">Đã bán ra</p>
        <p className="mt-1.5 text-2xl font-semibold tracking-tight text-mist-100 tabular-nums">
          {stats.sold} lượt đăng ký
        </p>
        <p className="mt-1.5 text-[11px] leading-relaxed text-mist-300 tabular-nums">
          Thêm {stats.renewals} lượt gia hạn · tổng {stats.soldPeriods} {unitText} đã bán
        </p>
      </div>

      <div className="surface p-4 text-mist-100">
        <p className="text-xs font-medium text-mist-100">Sắp hết hạn trong 30 ngày</p>
        <p
          className={`mt-1.5 text-2xl font-semibold tracking-tight tabular-nums ${
            stats.expiring30 > 0 ? 'text-warning' : 'text-mist-100'
          }`}
        >
          {stats.expiring30} gói
        </p>
        <p className="mt-1.5 text-[11px] leading-relaxed text-mist-300 tabular-nums">
          {stats.expired} đã hết hạn · {stats.cancelled} đã hủy
        </p>
      </div>

      <div className="surface p-4 text-mist-100">
        <p className="text-xs font-medium text-mist-100">Doanh thu (chưa VAT)</p>
        <p className="mt-1.5 text-xl font-semibold tracking-tight text-rev tabular-nums">
          {formatVND(stats.revenue)}
        </p>
        <p className="mt-1.5 text-[11px] leading-relaxed text-mist-300">
          Tính theo giá lúc bán, gồm cả gia hạn
        </p>
      </div>

      <div className="surface p-4 text-mist-100">
        <p className="text-xs font-medium text-mist-100">Lợi nhuận gộp</p>
        <p
          className={`mt-1.5 text-xl font-semibold tracking-tight tabular-nums ${
            stats.profit >= 0 ? 'text-profit' : 'text-danger'
          }`}
        >
          {formatVND(stats.profit)}
        </p>
        <p className="mt-1.5 text-[11px] leading-relaxed text-mist-300 tabular-nums">
          Biên {stats.margin.toFixed(1)}%
        </p>
      </div>
    </div>
  )
}