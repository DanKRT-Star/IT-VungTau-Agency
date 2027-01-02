import {
  CalendarClock,
  CheckCircle2,
  FolderKanban,
  Inbox,
  LayoutGrid,
  ReceiptText,
  SquareKanban,
  TicketCheck,
  Users,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { statsService } from '../../services/statsService'
import { useAuthStore } from '../../stores/useAuthStore'
import type { MyOverview } from '../../types/stats'
import { getApiErrorMessage } from '../../utils/apiError'
import { formatVND } from '../../utils/format'
import { hasAnyPermission, hasPermission, PERM } from '../../utils/permissions'
import { TICKET_TYPE_LABELS } from '../../utils/ticket'
import { MetricDonutChart } from '../charts/MetricCharts'
import { Reveal } from './animation'
import { CustomerReviewsCard } from './CustomerReviewsCard'
import { GreetingCard } from './GreetingCard'
import { compact, intFmt, pctFmt, vndFmt } from './helpers'
import { MyKpiPanel } from './MyKpiPanel'
import { Kpi } from './ui'

export function PersonalOverview() {
  const user = useAuthStore((s) => s.user)
  const [data, setData] = useState<MyOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const canViewOwnKpi = hasPermission(user, PERM.kpiViewOwn)
  const canViewReviewsPage = hasAnyPermission(user, [
    PERM.statsView,
    PERM.ticketView,
    PERM.projectView,
  ])

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoading(true)
      setError(null)
      try {
        const res = await statsService.fetchMyOverview()
        if (!active) return
        setData(res)
      } catch (err) {
        if (!active) return
        setError(getApiErrorMessage(err, 'Không tải được dữ liệu tổng quan cá nhân.'))
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [])

  const quickLinks = useMemo(
    () =>
      [
        { to: '/workspace', label: 'Workspace', icon: SquareKanban, show: true },
        {
          to: '/tickets',
          label: 'Ticket & Yêu cầu',
          icon: TicketCheck,
          show: hasPermission(user, PERM.ticketView),
        },
        {
          to: '/projects',
          label: 'Dự án',
          icon: FolderKanban,
          show: hasPermission(user, PERM.projectView),
        },
        {
          to: '/customers',
          label: 'Khách hàng',
          icon: Users,
          show: hasPermission(user, PERM.customerView),
        },
        {
          to: '/invoices',
          label: 'Hóa đơn',
          icon: ReceiptText,
          show: hasPermission(user, PERM.invoiceView),
        },
      ].filter((item) => item.show),
    [user]
  )

  const ticketTypeData = useMemo(
    () =>
      data?.tickets.available
        ? data.tickets.inPeriod.byType.map((entry) => ({
            label: TICKET_TYPE_LABELS[entry.type] || entry.type,
            value: entry.count,
          }))
        : [],
    [data]
  )

  const invoiceData = useMemo(
    () =>
      data?.invoices.available
        ? [
            {
              label: 'Đã thanh toán',
              value: data.invoices.inPeriod.paidCount,
              color: 'var(--chart-1)',
            },
            {
              label: 'Chờ thanh toán',
              value: data.invoices.inPeriod.unpaidCount,
              color: 'var(--chart-2)',
            },
            {
              label: 'Bản nháp',
              value: data.invoices.inPeriod.draftCount,
              color: 'var(--chart-3)',
            },
            {
              label: 'Đã hủy',
              value: data.invoices.inPeriod.voidCount,
              color: 'var(--color-danger)',
            },
          ]
        : [],
    [data]
  )

  const showCharts = Boolean(data?.tickets.available || data?.invoices.available)

  return (
    <div className="min-w-0 space-y-5 sm:space-y-6">
      <GreetingCard
        subtitle="Tổng quan công việc và KPI theo đúng các quyền được cấp cho tài khoản của bạn."
        actions={quickLinks.map((item) => {
          const Icon = item.icon
          return (
            <Link key={item.to} to={item.to} className="btn btn-ghost text-xs">
              <Icon className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          )
        })}
      />

      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" role="status" aria-label="Đang tải tổng quan">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="shimmer h-28 rounded-xl" />
          ))}
        </div>
      ) : data ? (
        <div className="space-y-5 sm:space-y-6">
          {/* KPI nhanh theo quyền */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi
              label="Thẻ đang làm"
              value={data.workspace.openCards}
              format={intFmt}
              hint={`${data.workspace.overdueCards} thẻ quá hạn`}
              icon={LayoutGrid}
              iconGradient="from-primary to-success"
            />
            <Kpi
              label="Workspace tham gia"
              value={data.workspace.workspaceCount}
              format={intFmt}
              hint="Không gian làm việc đang hoạt động"
              icon={SquareKanban}
              iconGradient="from-chart-3 to-chart-3"
              delay={60}
            />

            {data.tickets.available && (
              <>
                <Kpi
                  label="Ticket đang chờ"
                  value={data.tickets.openNow.total}
                  format={intFmt}
                  hint={`${data.tickets.openNow.open} mới · ${data.tickets.openNow.inReview} đang xem`}
                  icon={TicketCheck}
                  iconGradient="from-special to-special"
                  delay={120}
                />
                <Kpi
                  label="Ticket tháng này"
                  value={data.tickets.inPeriod.total}
                  format={intFmt}
                  hint={`${data.tickets.inPeriod.done} hoàn thành`}
                  icon={Inbox}
                  iconGradient="from-warning to-warning-hover"
                  delay={180}
                />
              </>
            )}

            {data.projects.available && (
              <>
                <Kpi
                  label="Dự án đang chạy"
                  value={data.projects.active}
                  format={intFmt}
                  hint={`${data.projects.completed} hoàn thành · ${data.projects.total} tổng`}
                  icon={FolderKanban}
                  iconGradient="from-success to-success-hover"
                  delay={120}
                />
                <Kpi
                  label="Gói sắp đến hạn"
                  value={data.projects.expiringSoon30}
                  format={intFmt}
                  hint="Trong 30 ngày tới"
                  icon={CalendarClock}
                  iconGradient="from-warning to-warning-hover"
                  delay={180}
                />
              </>
            )}

            {data.customers.available && (
              <Kpi
                label="Khách hàng phụ trách"
                value={data.customers.total}
                format={intFmt}
                hint={`${data.customers.portalEnabled} khách đã bật portal`}
                icon={Users}
                iconGradient="from-primary to-primary"
                delay={120}
              />
            )}

            {data.invoices.available && (
              <>
                <Kpi
                  label="Hóa đơn chờ thu"
                  value={data.invoices.outstandingNow.amount}
                  format={vndFmt}
                  mobileFormat={compact}
                  hint={`${data.invoices.outstandingNow.count} hóa đơn cần theo dõi`}
                  icon={ReceiptText}
                  iconGradient="from-warning to-warning-hover"
                  delay={180}
                />
                <Kpi
                  label="Tỷ lệ thu hóa đơn"
                  value={data.invoices.inPeriod.collectionRatePct}
                  format={pctFmt}
                  hint={`${data.invoices.inPeriod.paidCount}/${data.invoices.inPeriod.collectibleCount} HĐ trong kỳ`}
                  icon={CheckCircle2}
                  iconGradient="from-primary to-success"
                  delay={240}
                />
              </>
            )}
          </div>

          {/* Biểu đồ theo đúng quyền */}
          {showCharts && (
            <div
              className={`grid gap-5 ${
                data.tickets.available && data.invoices.available ? 'lg:grid-cols-2' : ''
              }`}
            >
              {data.invoices.available && (
                <Reveal className="h-full min-w-0">
                  <MetricDonutChart
                    title="Hóa đơn theo trạng thái"
                    description={`${data.invoices.inPeriod.totalCount} hóa đơn trong tháng này`}
                    data={invoiceData}
                    showPercent
                    valueFormatter={(v) => `${Math.round(v)} HĐ`}
                    footer={
                      <div className="border-t border-line pt-2.5 text-[11px] text-fg-muted">
                        Đã thu:{' '}
                        <span className="font-semibold text-success">
                          {formatVND(data.invoices.inPeriod.paidAmount)}
                        </span>
                        {' · '}
                        Chờ thu:{' '}
                        <span className="font-semibold text-warning">
                          {formatVND(data.invoices.outstandingNow.amount)}
                        </span>
                      </div>
                    }
                  />
                </Reveal>
              )}

              {data.tickets.available && (
                <Reveal delay={80} className="h-full min-w-0">
                  <MetricDonutChart
                    title="Ticket theo loại yêu cầu"
                    description={`${data.tickets.inPeriod.total} ticket phát sinh trong tháng này`}
                    data={ticketTypeData}
                    showPercent
                    valueFormatter={(v) => `${Math.round(v)} ticket`}
                    footer={
                      <div className="border-t border-line pt-2.5 text-[11px] text-fg-muted">
                        Hoàn thành:{' '}
                        <span className="font-semibold text-success">
                          {data.tickets.inPeriod.done}
                        </span>
                        {' · '}
                        Đang chờ xử lý:{' '}
                        <span className="font-semibold text-warning">
                          {data.tickets.openNow.total}
                        </span>
                      </div>
                    }
                  />
                </Reveal>
              )}
            </div>
          )}

          {/* KPI cá nhân theo các nhóm quyền được cấp */}
          {canViewOwnKpi && <MyKpiPanel title="KPI của tôi" />}

          {/* Đánh giá khách hàng về bản thân */}
          {canViewReviewsPage && (
            <CustomerReviewsCard
              reviews={data.reviews}
              heading="Đánh giá về tôi"
              description="Phản hồi của khách hàng cho các dự án và ticket do bạn phụ trách."
              showAllLink={canViewReviewsPage}
            />
          )}
        </div>
      ) : null}
    </div>
  )
}
