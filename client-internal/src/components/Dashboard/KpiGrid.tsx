import {
  BadgePercent,
  Briefcase,
  CircleDollarSign,
  Globe,
  RefreshCw,
  Repeat,
  Users,
} from 'lucide-react'
import type { StatsOverview } from '../../types/stats'
import { formatVND } from '../../utils/format'
import { CountUp, Reveal } from './animation'
import { compact, pct, pctFmt, vndFmt } from './helpers'
import { Kpi } from './ui'
import { RevenueHero } from './RevenueHero'

export function KpiGrid({ data }: { data: StatsOverview }) {
  return (
    <>
      {/* KPI */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <RevenueHero
          revenue={data.summary.revenue}
          timeline={data.timeline}
          groupBy={data.range.groupBy}
        />
        <Kpi
          label="Lợi nhuận gộp"
          value={data.summary.grossProfit}
          format={vndFmt}
          mobileFormat={compact}
          hint={`Biên ${pct(data.summary.marginPct)}`}
          icon={CircleDollarSign}
          iconGradient="from-success to-success-hover"
          delay={80}
        />
        <Kpi
          label="MRR (thu định kỳ / tháng)"
          value={data.summary.mrr}
          format={vndFmt}
          mobileFormat={compact}
          hint={`ARR ${formatVND(data.summary.arr)} · tính đến hôm nay`}
          icon={Repeat}
          iconGradient="from-primary to-primary"
          delay={160}
        />
        <Kpi
          label="Tỷ lệ gia hạn"
          value={data.retention.renewalRatePct}
          format={pctFmt}
          hint={`Rời bỏ ${pct(data.retention.churnRatePct)} · ${data.retention.due} gói đến hạn`}
          icon={RefreshCw}
          iconGradient="from-warning to-warning-hover"
        />
        <Kpi
          label="Doanh thu web"
          value={data.summary.webRevenue}
          format={vndFmt}
          mobileFormat={compact}
          hint={`Dịch vụ: ${formatVND(data.summary.serviceRevenue)} (${pct(data.summary.recurringSharePct)})`}
          icon={Globe}
          iconGradient="from-primary to-success"
          delay={70}
        />
        <Kpi
          label="Dự án có mua dịch vụ"
          value={data.attachRatePct}
          format={pctFmt}
          hint="Tỷ lệ gắn kèm"
          icon={Briefcase}
          iconGradient="from-special to-special"
          delay={140}
        />
        <Kpi
          label="Top 5 khách chiếm"
          value={data.concentration.top5SharePct}
          format={pctFmt}
          hint="Mức tập trung doanh thu"
          icon={Users}
          iconGradient="from-danger to-danger"
          delay={210}
        />
      </div>

      {/* Giảm giá: tách thành dải riêng vì chú thích dài */}
      <Reveal>
        <div className="surface flex flex-wrap items-center gap-x-8 gap-y-3 px-5 py-3.5 text-fg">
          <div className="flex items-center gap-3">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-warning to-warning-hover">
              <BadgePercent aria-hidden="true" className="size-5 text-on-solid" />
            </div>
            <div>
              <div className="text-xs font-medium text-fg">Giảm giá hóa đơn</div>
              <div className="mt-0.5 text-xl font-semibold text-warning tabular-nums">
                <CountUp value={data.summary.discount} format={vndFmt} />
              </div>
            </div>
          </div>
          <p className="text-[12px] leading-relaxed text-fg-soft">
            Giảm doanh thu chưa VAT: {formatVND(data.summary.discountExVat)} · Giảm VAT:{' '}
            {formatVND(data.summary.discountVat)}
          </p>
        </div>
      </Reveal>
    </>
  )
}