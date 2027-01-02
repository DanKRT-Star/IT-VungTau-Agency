import type { ReactNode } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { InView } from '../Dashboard/animation'
import type { MetricDatum } from './chartUtils'
import { ChartPanel } from './ChartPanel'
import type { StatsGroupBy } from '../../types/stats'
import { GROUP_BY_LABEL, formatBucketAxis, formatBucketTooltip } from './bucketLabels'

const CHART_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'var(--color-special)',
  'var(--color-danger)',
]

const tooltipStyle = {
  backgroundColor: 'var(--t-tooltip-bg, var(--color-surface))',
  border: '1px solid var(--color-line-strong)',
  borderRadius: '0.75rem',
  color: 'var(--color-fg)',
  fontSize: '12px',
  boxShadow: 'var(--shadow-lg)',
}

const tooltipItemStyle = { color: 'var(--color-fg)' }
const tooltipLabelStyle = { color: 'var(--color-fg-soft)', fontWeight: 600 }

const axisTick = { fill: 'var(--color-fg-muted)', fontSize: 11 }

// Đọc động cấu hình giảm chuyển động thay vì cố định lúc nạp module
const shouldAnimateChart = () =>
  typeof window === 'undefined' ||
  !window.matchMedia('(prefers-reduced-motion: reduce)').matches

const compactNumber = (value: number) => {
  const abs = Math.abs(value)
  if (abs >= 1e9) return `${(value / 1e9).toFixed(1)}t`
  if (abs >= 1e6) return `${(value / 1e6).toFixed(1)}tr`
  if (abs >= 1e3) return `${Math.round(value / 1e3)}k`
  return String(Math.round(value))
}

function NoChartData() {
  return (
    <div className="flex h-56 items-center justify-center text-sm text-fg-muted">
      Chưa có dữ liệu để hiển thị.
    </div>
  )
}

export function MetricBarChart({
  title,
  description,
  data,
  valueFormatter = compactNumber,
  axisFormatter = compactNumber,
  seriesName = 'Giá trị',
}: {
  title: string
  description?: string
  data: MetricDatum[]
  valueFormatter?: (value: number) => string
  axisFormatter?: (value: number) => string
  seriesName?: string
}) {
  const chartHeight = Math.max(220, Math.min(360, data.length * 38 + 72))
  const yAxisWidth = typeof window !== 'undefined' && window.innerWidth < 640 ? 88 : 128

  return (
    <ChartPanel title={title} description={description}>
      {data.length === 0 ? (
        <NoChartData />
      ) : (
        <div style={{ height: chartHeight }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              layout="vertical"
              margin={{ top: 4, right: 16, bottom: 4, left: 4 }}
            >
              <CartesianGrid
                horizontal={false}
                stroke="var(--color-line)"
                strokeDasharray="3 3"
              />
              <XAxis
                type="number"
                tick={axisTick}
                tickFormatter={axisFormatter}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="label"
                width={yAxisWidth}
                tick={axisTick}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                formatter={(value) => valueFormatter(Number(value))}
                contentStyle={tooltipStyle}
                itemStyle={tooltipItemStyle}
                labelStyle={tooltipLabelStyle}
                cursor={{ fill: 'var(--color-line)', fillOpacity: 0.28 }}
              />
              <Bar
                dataKey="value"
                name={seriesName}
                radius={[0, 6, 6, 0]}
                maxBarSize={24}
                isAnimationActive={shouldAnimateChart()}
                animationDuration={900}
                animationEasing="ease-out"
              >
                {data.map((entry, index) => (
                  <Cell key={`${entry.label}-${index}`} fill={entry.color || CHART_COLORS[0]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartPanel>
  )
}

export function MetricDonutChart({
  title,
  description,
  action,
  controls,
  data,
  valueFormatter = compactNumber,
  showPercent = false,
  footer,
}: {
  title: string
  description?: string
  action?: ReactNode
  controls?: ReactNode
  data: MetricDatum[]
  valueFormatter?: (value: number) => string
  showPercent?: boolean
  footer?: ReactNode
}) {
  const visibleData = data.filter((entry) => entry.value > 0)
  const total = visibleData.reduce((sum, entry) => sum + entry.value, 0)
  const fmtPct = (value: number) =>
    total > 0 ? `${((value / total) * 100).toFixed(1).replace('.', ',')}%` : '0%'

  return (
    <ChartPanel title={title} description={description} action={action}>
      {controls && <div className="mb-3">{controls}</div>}
      {visibleData.length === 0 ? (
        <NoChartData />
      ) : (
        <div className="flex flex-1 flex-col gap-3">
          <InView minHeight={192}>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={visibleData}
                    dataKey="value"
                    nameKey="label"
                    innerRadius="56%"
                    outerRadius="82%"
                    paddingAngle={2.5}
                    stroke="none"
                    isAnimationActive={shouldAnimateChart()}
                    animationDuration={900}
                    animationEasing="ease-out"
                  >
                    {visibleData.map((entry, index) => (
                      <Cell
                        key={`${entry.label}-${index}`}
                        fill={entry.color || CHART_COLORS[index % CHART_COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value) => {
                      const numeric = Number(value)
                      const label = valueFormatter(numeric)
                      return showPercent ? `${label} (${fmtPct(numeric)})` : label
                    }}
                    contentStyle={tooltipStyle}
                    itemStyle={tooltipItemStyle}
                    labelStyle={tooltipLabelStyle}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </InView>
          <ul className="space-y-1.5 text-xs">
            {visibleData.map((entry, index) => {
              const color = entry.color || CHART_COLORS[index % CHART_COLORS.length]
              return (
                <li
                  key={`${entry.label}-${index}`}
                  className="flex items-center justify-between gap-2 text-fg-soft"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: color }}
                    />
                    <span className="truncate">{entry.label}</span>
                  </span>
                  <span className="shrink-0 font-medium text-fg tabular-nums">
                    {valueFormatter(entry.value)}
                    {showPercent && (
                      <span className="ml-1.5 font-normal text-fg-muted">
                        {fmtPct(entry.value)}
                      </span>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
          {footer && <div className="mt-auto">{footer}</div>}
        </div>
      )}
    </ChartPanel>
  )
}

export function MetricSparkline({
  data,
  groupBy = 'month',
  color = 'var(--chart-1)',
  seriesName = 'Giá trị',
  ariaLabel,
  gradientId = 'dashboardMetricFill',
}: {
  data: Array<{ key: string; value: number }>
  groupBy?: StatsGroupBy
  color?: string
  seriesName?: string
  ariaLabel?: string
  gradientId?: string
}) {
  if (data.length < 2) {
    return (
      <div className="flex h-32 items-center justify-center text-xs text-fg-muted">
        Cần ít nhất 2 mốc thời gian để hiển thị biểu đồ.
      </div>
    )
  }
  const hasNegative = data.some((point) => point.value < 0)

  return (
    <div
      className="h-32 w-full"
      aria-label={ariaLabel || `Biểu đồ ${seriesName.toLowerCase()} theo ${GROUP_BY_LABEL[groupBy]}`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.32} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          {hasNegative && (
            <ReferenceLine y={0} stroke="var(--color-line-strong)" strokeDasharray="3 3" />
          )}
          <Tooltip
            formatter={(value) =>
              new Intl.NumberFormat('vi-VN', {
                style: 'currency',
                currency: 'VND',
                maximumFractionDigits: 0,
              }).format(Number(value))
            }
            labelFormatter={(label) => formatBucketTooltip(String(label), groupBy)}
            contentStyle={tooltipStyle}
            itemStyle={tooltipItemStyle}
            labelStyle={tooltipLabelStyle}
          />
          <XAxis
            dataKey="key"
            tick={axisTick}
            tickFormatter={(key) => formatBucketAxis(String(key), groupBy)}
            interval={Math.max(0, Math.ceil(data.length / 4) - 1)}
            padding={{ left: 12, right: 12 }}
            axisLine={false}
            tickLine={false}
          />
          <Area
            type="monotone"
            dataKey="value"
            name={seriesName}
            stroke={color}
            strokeWidth={2.5}
            fill={`url(#${gradientId})`}
            isAnimationActive={shouldAnimateChart()}
            animationDuration={1400}
            animationEasing="ease-out"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

export function RevenueSparkline({
  data,
  groupBy = 'month',
}: {
  data: Array<{ key: string; revenue: number }>
  groupBy?: StatsGroupBy
}) {
  return (
    <MetricSparkline
      data={data.map(({ key, revenue }) => ({ key, value: revenue }))}
      groupBy={groupBy}
      color="var(--chart-1)"
      seriesName="Doanh thu"
      ariaLabel={`Biểu đồ doanh thu thuần theo ${GROUP_BY_LABEL[groupBy]}`}
      gradientId="dashboardRevenueFill"
    />
  )
}

export function MrrServiceMiniChart({
  data,
  color = 'var(--chart-3)',
}: {
  data: Array<{ name: string; mrr: number }>
  color?: string
}) {
  if (data.length === 0) {
    return (
      <div className="flex h-32 items-center justify-center text-xs text-fg-muted">
        Chưa có gói định kỳ đang hoạt động.
      </div>
    )
  }

  return (
    <div className="h-32 w-full" aria-label="Cơ cấu MRR theo loại dịch vụ">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
          <Tooltip
            formatter={(value) => [
              `${new Intl.NumberFormat('vi-VN', {
                style: 'currency',
                currency: 'VND',
                maximumFractionDigits: 0,
              }).format(Number(value))}/tháng`,
              'MRR',
            ]}
            contentStyle={tooltipStyle}
            itemStyle={tooltipItemStyle}
            labelStyle={tooltipLabelStyle}
            cursor={{ fill: 'var(--color-line)', fillOpacity: 0.28 }}
          />
          <XAxis
            dataKey="name"
            tick={axisTick}
            tickFormatter={(name) => {
              const s = String(name)
              return s.length > 9 ? `${s.slice(0, 8)}…` : s
            }}
            axisLine={false}
            tickLine={false}
          />
          <Bar
            dataKey="mrr"
            name="MRR"
            fill={color}
            radius={[4, 4, 0, 0]}
            maxBarSize={32}
            isAnimationActive={shouldAnimateChart()}
            animationDuration={900}
            animationEasing="ease-out"
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function RevenueProfitChart({
  data,
  groupBy = 'month',
}: {
  data: Array<{ key: string; revenue: number; profit: number }>
  groupBy?: StatsGroupBy
}) {
  const formatVND = (value: number) =>
    new Intl.NumberFormat('vi-VN', {
      style: 'currency',
      currency: 'VND',
      maximumFractionDigits: 0,
    }).format(value)

  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 4, left: 0 }}>
          <CartesianGrid stroke="var(--color-line)" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="key"
            tick={axisTick}
            tickFormatter={(key) => formatBucketAxis(String(key), groupBy)}
            minTickGap={16}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={axisTick}
            tickFormatter={compactNumber}
            domain={['auto', 'auto']}
            axisLine={false}
            tickLine={false}
            width={48}
          />
          <ReferenceLine y={0} stroke="var(--color-line-strong)" strokeDasharray="3 3" />
          <Tooltip
            formatter={(value, name) => [
              formatVND(Number(value)),
              name === 'revenue' ? 'Doanh thu' : 'Lợi nhuận',
            ]}
            labelFormatter={(key) => formatBucketTooltip(String(key), groupBy)}
            contentStyle={tooltipStyle}
            itemStyle={tooltipItemStyle}
            labelStyle={tooltipLabelStyle}
          />
          <Legend
            formatter={(value) => (value === 'revenue' ? 'Doanh thu' : 'Lợi nhuận')}
            wrapperStyle={{ color: 'var(--color-fg-soft)', fontSize: 11 }}
          />
          <Bar
            dataKey="revenue"
            name="revenue"
            fill="var(--chart-1)"
            radius={[4, 4, 0, 0]}
            isAnimationActive={shouldAnimateChart()}
            animationBegin={0}
            animationDuration={900}
            animationEasing="ease-out"
          />
          <Bar
            dataKey="profit"
            name="profit"
            fill="var(--chart-2)"
            radius={[4, 4, 0, 0]}
            isAnimationActive={shouldAnimateChart()}
            animationBegin={350}
            animationDuration={900}
            animationEasing="ease-out"
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
} 