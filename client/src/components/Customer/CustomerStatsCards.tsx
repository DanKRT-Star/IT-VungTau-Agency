import { formatVND } from '../../utils/format'

interface Props {
  totalRevenue: number
  totalProfit: number
  projectCount: number
}

export function CustomerStatsCards({ totalRevenue, totalProfit, projectCount }: Props) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div className="surface p-5">
        <p className="text-xs font-medium text-mist-400">Tổng doanh thu</p>
        <p className="mt-1.5 text-2xl font-semibold tracking-tight text-rev tabular-nums">
          {formatVND(totalRevenue)}
        </p>
        <p className="mt-1 text-xs text-mist-400 tabular-nums">
          Từ {projectCount} dự án của khách hàng
        </p>
      </div>

      <div className="surface p-5">
        <p className="text-xs font-medium text-mist-400">Lợi nhuận</p>
        <p
          className={`mt-1.5 text-2xl font-semibold tracking-tight tabular-nums ${
            totalProfit >= 0 ? 'text-profit' : 'text-danger'
          }`}
        >
          {formatVND(totalProfit)}
        </p>
        <p className="mt-1 text-xs text-mist-400 tabular-nums">
          Từ {projectCount} dự án của khách hàng
        </p>
      </div>
    </div>
  )
}