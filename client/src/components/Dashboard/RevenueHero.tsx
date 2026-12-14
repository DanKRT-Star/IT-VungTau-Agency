import type { StatsGroupBy, StatsOverview } from '../../types/stats'
import { RevenueSparkline } from '../charts/MetricCharts'
import { CountUp, Reveal } from './animation'
import { vndFmt } from './helpers'

export function RevenueHero({
  revenue,
  timeline,
  groupBy,
}: {
  revenue: number
  timeline: StatsOverview['timeline']
  groupBy: StatsGroupBy
}) {
  return (
    <Reveal className="col-span-2 h-full">
      <div className="surface flex h-full flex-col justify-between overflow-hidden p-4 sm:p-5">
        <div>
          <div className="text-xs font-medium text-mist-100">Doanh thu thuần</div>
          <div className="mt-1.5 text-3xl font-semibold tracking-tight wrap-break-word text-rev tabular-nums sm:text-4xl">
            <CountUp value={revenue} format={vndFmt} />
          </div>
        </div>
        <div className="mt-4 sm:mt-5">
          <RevenueSparkline
            groupBy={groupBy}
            data={timeline.map(({ key, revenue }) => ({ key, revenue }))}
          />
        </div>
      </div>
    </Reveal>
  )
}