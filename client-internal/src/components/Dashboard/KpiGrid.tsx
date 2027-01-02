import {
  BadgePercent,
  CheckCircle2,
  Inbox,
  ReceiptText,
  Star,
  TicketCheck,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import type { StatsOverview } from '../../types/stats'
import { formatVND } from '../../utils/format'
import { CountUp, Reveal } from './animation'
import { compact, intFmt, pctFmt, vndFmt } from './helpers'
import { Kpi } from './ui'
import { GrossProfitHero, MrrHero, RevenueHero } from './RevenueHero'

export function KpiGrid({ data }: { data: StatsOverview }) {
  const { invoices, tickets } = data
  const adjustmentDueCount = invoices.outstandingNow.adjustmentDueCount ?? 0
  const refundDueCount = invoices.outstandingNow.refundDueCount ?? 0
  const refundDueAmount = invoices.outstandingNow.refundDueAmount ?? 0
  const outstandingHint = `${invoices.outstandingNow.count} hóa đơn chưa thu (${invoices.outstandingNow.unpaidCount} chờ · ${invoices.outstandingNow.draftCount} nháp${
    adjustmentDueCount > 0 ? ` · ${adjustmentDueCount} chênh lệch` : ''
  })${refundDueCount > 0 ? ` · Cần hoàn ${formatVND(refundDueAmount)}` : ''}`
  const collectionHint = `${invoices.inPeriod.paidCount}/${invoices.inPeriod.collectibleCount} hóa đơn trong kỳ đã thu`
  const openTicketsHint = `${tickets.openNow.open} mới · ${tickets.openNow.inReview} đang xem · ${tickets.openNow.needsInfo} chờ khách`
  const periodTicketsHint = `${tickets.inPeriod.done} hoàn thành · ${tickets.inPeriod.rejected} từ chối`

  return (
    <>
      {/* 3 thẻ chính có biểu đồ: Doanh thu (xanh lá) · Lợi nhuận gộp (vàng cam) · MRR (xanh dương) */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <RevenueHero
          revenue={data.summary.revenue}
          timeline={data.timeline}
          groupBy={data.range.groupBy}
        />
        <GrossProfitHero
          grossProfit={data.summary.grossProfit}
          marginPct={data.summary.marginPct}
          timeline={data.timeline}
          groupBy={data.range.groupBy}
        />
        <MrrHero
          mrr={data.summary.mrr}
          arr={data.summary.arr}
          services={data.services}
        />
      </div>

      {/* KPI hóa đơn & ticket theo quyền */}
      {(invoices.available || tickets.available) && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {invoices.available && (
            <>
              <Kpi
                label="Hóa đơn chờ thu"
                value={invoices.outstandingNow.amount}
                format={vndFmt}
                mobileFormat={compact}
                hint={outstandingHint}
                icon={ReceiptText}
                iconGradient="from-warning to-warning-hover"
              />
              <Kpi
                label="Tỷ lệ thu hóa đơn"
                value={invoices.inPeriod.collectionRatePct}
                format={pctFmt}
                hint={collectionHint}
                icon={CheckCircle2}
                iconGradient="from-primary to-success"
                delay={70}
              />
            </>
          )}
          {tickets.available && (
            <>
              <Kpi
                label="Ticket đang chờ xử lý"
                value={tickets.openNow.total}
                format={intFmt}
                hint={openTicketsHint}
                icon={TicketCheck}
                iconGradient="from-special to-special"
                delay={140}
              />
              <Kpi
                label="Ticket trong kỳ"
                value={tickets.inPeriod.total}
                format={intFmt}
                hint={periodTicketsHint}
                icon={Inbox}
                iconGradient="from-chart-3 to-chart-3"
                delay={210}
              />
            </>
          )}
        </div>
      )}

      {/* Giảm giá & CSAT đánh giá khách hàng */}
      <Reveal>
        <div className="grid gap-3 lg:grid-cols-2">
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

          <Link
            to={data.reviews?.lowCountAllTime ? '/reviews?flaggedLow=true' : '/reviews'}
            className="surface flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-fg transition-colors hover:border-line-strong"
          >
            <div className="flex items-center gap-3">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-primary to-warning">
                <Star aria-hidden="true" className="size-5 text-on-solid" />
              </div>
              <div>
                <div className="text-xs font-medium text-fg">Đánh giá khách hàng (CSAT)</div>
                <div className="mt-0.5 text-xl font-semibold text-fg tabular-nums">
                  {data.reviews?.inPeriod.avgResultRating != null
                    ? `${data.reviews.inPeriod.avgResultRating}/5★`
                    : '—'}
                </div>
              </div>
            </div>
            <p className="text-[12px] leading-relaxed text-fg-soft">
              {data.reviews?.inPeriod.total ?? 0} lượt trong kỳ
              {data.reviews?.inPeriod.avgStaffRating != null
                ? ` · Nhân sự ${data.reviews.inPeriod.avgStaffRating}/5★`
                : ''}
              {(data.reviews?.lowCountAllTime ?? 0) > 0 && (
                <span className="ml-1 font-semibold text-danger">
                  · {data.reviews?.lowCountAllTime} đánh giá ≤ 2★
                </span>
              )}
            </p>
          </Link>
        </div>
      </Reveal>
    </>
  )
}
