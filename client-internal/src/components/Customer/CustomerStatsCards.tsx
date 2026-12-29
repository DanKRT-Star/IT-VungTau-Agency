import { Wallet, TrendingUp, TrendingDown } from 'lucide-react'
import { StatCard } from '../ui/StatCard'
import { formatVND } from '../../utils/format'

interface Props {
  totalRevenue: number
  totalProfit: number
  projectCount: number
}

export function CustomerStatsCards({ totalRevenue, totalProfit, projectCount }: Props) {
  const hint = `Từ ${projectCount} dự án của khách hàng`
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <StatCard label="Tổng doanh thu" value={formatVND(totalRevenue)} hint={hint} icon={Wallet} tone="warning" />
      <StatCard
        label="Lợi nhuận"
        value={formatVND(totalProfit)}
        hint={hint}
        icon={totalProfit >= 0 ? TrendingUp : TrendingDown}
        tone={totalProfit >= 0 ? 'success' : 'danger'}
      />
    </div>
  )
}
