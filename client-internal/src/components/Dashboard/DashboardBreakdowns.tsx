import { useMemo, useState } from 'react'
import { usePermissions } from '../../hooks/usePermissions'
import { MetricDonutChart } from '../charts/MetricCharts'
import { SegmentedTabs } from '../ui/SegmentedTabs'
import type { StatsOverview } from '../../types/stats'
import { formatVND } from '../../utils/format'
import { TICKET_TYPE_LABELS } from '../../utils/ticket'
import { Reveal } from './animation'
import { compact } from './helpers'

type ServiceMode = 'usage' | 'revenue'

const SERVICE_MODE_OPTIONS: { value: ServiceMode; label: string }[] = [
  { value: 'usage', label: 'Đang dùng' },
  { value: 'revenue', label: 'Doanh thu' },
]

export function DashboardBreakdowns({ data }: { data: StatsOverview }) {
  const { canViewServices } = usePermissions()
  const [serviceMode, setServiceMode] = useState<ServiceMode>('usage')

  const serviceData = useMemo(() => {
    if (serviceMode === 'usage') {
      return data.serviceUsage.map((row) => ({
        label: row.name,
        value: row.running,
      }))
    }
    return data.services
      .filter((row) => row.revenue > 0)
      .sort((a, b) => b.revenue - a.revenue)
      .map((row) => ({
        label: row.name,
        value: row.revenue,
      }))
  }, [data.serviceUsage, data.services, serviceMode])

  const totalRunning = useMemo(
    () => data.serviceUsage.reduce((sum, row) => sum + row.running, 0),
    [data.serviceUsage]
  )

  const invoiceData = useMemo(
    () =>
      data.invoices.available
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
    [data.invoices]
  )

  const ticketTypeData = useMemo(
    () =>
      data.tickets.available
        ? data.tickets.inPeriod.byType.map((entry) => ({
            label: TICKET_TYPE_LABELS[entry.type] || entry.type,
            value: entry.count,
          }))
        : [],
    [data.tickets]
  )

  const visibleCount =
    (canViewServices ? 1 : 0) +
    (data.invoices.available ? 1 : 0) +
    (data.tickets.available ? 1 : 0)
  if (visibleCount === 0) return null

  const gridCols =
    visibleCount >= 3 ? 'lg:grid-cols-3' : visibleCount === 2 ? 'lg:grid-cols-2' : ''

  return (
    <div className={`grid gap-5 ${gridCols}`}>
      {canViewServices && (
        <Reveal delay={0} className="h-full min-w-0">
          <MetricDonutChart
            title="Tỷ trọng loại dịch vụ"
            description={
              serviceMode === 'usage'
                ? `Phân bổ theo ${totalRunning} gói đang hoạt động hiện tại`
                : 'Phân bổ theo doanh thu dịch vụ trong kỳ'
            }
            controls={
              <SegmentedTabs
                size="sm"
                options={SERVICE_MODE_OPTIONS}
                value={serviceMode}
                onChange={setServiceMode}
                ariaLabel="Chế độ xem cơ cấu dịch vụ"
              />
            }
            data={serviceData}
            showPercent
            valueFormatter={(value) =>
              serviceMode === 'usage' ? `${Math.round(value)} gói` : compact(value)
            }
          />
        </Reveal>
      )}

      {data.invoices.available && (
        <Reveal delay={80} className="h-full min-w-0">
          <MetricDonutChart
            title="Hóa đơn theo trạng thái"
            description={`${data.invoices.inPeriod.totalCount} hóa đơn phát hành trong kỳ`}
            data={invoiceData}
            showPercent
            valueFormatter={(value) => `${Math.round(value)} HĐ`}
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
                {(data.invoices.outstandingNow.refundDueAmount ?? 0) > 0 && (
                  <>
                    {' · '}
                    Cần hoàn:{' '}
                    <span className="font-semibold text-danger">
                      {formatVND(data.invoices.outstandingNow.refundDueAmount ?? 0)}
                    </span>
                  </>
                )}
              </div>
            }
          />
        </Reveal>
      )}

      {data.tickets.available && (
        <Reveal delay={160} className="h-full min-w-0">
          <MetricDonutChart
            title="Ticket theo loại yêu cầu"
            description={`${data.tickets.inPeriod.total} ticket phát sinh trong kỳ`}
            data={ticketTypeData}
            showPercent
            valueFormatter={(value) => `${Math.round(value)} ticket`}
            footer={
              <div className="border-t border-line pt-2.5 text-[11px] text-fg-muted">
                Hoàn thành:{' '}
                <span className="font-semibold text-success">{data.tickets.inPeriod.done}</span>
                {' · '}
                Đang chờ xử lý:{' '}
                <span className="font-semibold text-warning">{data.tickets.openNow.total}</span>
              </div>
            }
          />
        </Reveal>
      )}
    </div>
  )
}
