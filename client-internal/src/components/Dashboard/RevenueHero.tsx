import type { ReactNode } from 'react'
import type { StatsGroupBy, StatsOverview } from '../../types/stats'
import { formatVND } from '../../utils/format'
import { MetricSparkline, MrrServiceMiniChart } from '../charts/MetricCharts'
import { CountUp, Reveal } from './animation'
import { pctFmt, vndFmt } from './helpers'

function HeroMetricCard({
  label,
  value,
  hint,
  color,
  delay = 0,
  chart,
}: {
  label: string
  value: number
  hint?: string
  color: string
  delay?: number
  chart: ReactNode
}) {
  return (
    <Reveal delay={delay} className="h-full min-w-0">
      <div className="surface flex h-full flex-col justify-between overflow-hidden p-4 sm:p-5">
        <div>
          <div className="text-xs font-medium text-fg">{label}</div>
          <div
            className="mt-1.5 text-2xl font-semibold tracking-tight wrap-break-word tabular-nums sm:text-3xl"
            style={{ color }}
          >
            <CountUp value={value} format={vndFmt} />
          </div>
          {hint && <p className="mt-1 text-xs text-fg-muted">{hint}</p>}
        </div>
        <div className="mt-3 sm:mt-4">{chart}</div>
      </div>
    </Reveal>
  )
}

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
    <HeroMetricCard
      label="Doanh thu thuần"
      value={revenue}
      hint="Chưa gồm VAT trong kỳ đã chọn"
      color="var(--chart-1)"
      chart={
        <MetricSparkline
          groupBy={groupBy}
          color="var(--chart-1)"
          seriesName="Doanh thu thuần"
          gradientId="dashboardRevenueFill"
          data={timeline.map(({ key, revenue: val }) => ({ key, value: val }))}
        />
      }
    />
  )
}

export function GrossProfitHero({
  grossProfit,
  marginPct,
  timeline,
  groupBy,
}: {
  grossProfit: number
  marginPct: number | null
  timeline: StatsOverview['timeline']
  groupBy: StatsGroupBy
}) {
  return (
    <HeroMetricCard
      label="Lợi nhuận gộp"
      value={grossProfit}
      hint={`Biên ${marginPct !== null ? pctFmt(marginPct) : '—'}`}
      color="var(--chart-2)"
      delay={80}
      chart={
        <MetricSparkline
          groupBy={groupBy}
          color="var(--chart-2)"
          seriesName="Lợi nhuận gộp"
          gradientId="dashboardProfitFill"
          data={timeline.map(({ key, profit }) => ({ key, value: profit }))}
        />
      }
    />
  )
}

export function MrrHero({
  mrr,
  arr,
  services,
}: {
  mrr: number
  arr: number
  services: StatsOverview['services']
}) {
  const mrrData = services
    .filter((s) => (s.mrr ?? 0) > 0)
    .sort((a, b) => (b.mrr ?? 0) - (a.mrr ?? 0))
    .slice(0, 6)
    .map((s) => ({ name: s.name, mrr: s.mrr ?? 0 }))

  return (
    <HeroMetricCard
      label="MRR (thu định kỳ / tháng)"
      value={mrr}
      hint={`ARR ${formatVND(arr)} · tính đến hôm nay`}
      color="var(--chart-3)"
      delay={160}
      chart={<MrrServiceMiniChart data={mrrData} color="var(--chart-3)" />}
    />
  )
}