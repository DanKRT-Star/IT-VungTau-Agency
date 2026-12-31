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
import type { MetricDatum } from './chartUtils'
import { ChartPanel } from './ChartPanel'
import type { StatsGroupBy } from '../../types/stats'
import { GROUP_BY_LABEL, formatBucketAxis, formatBucketTooltip } from './bucketLabels'

const CHART_COLORS = [
  'var(--color-success)',
  'var(--color-warning)',
  'var(--color-danger)',
  'var(--color-fg-soft)',
  'var(--color-line-strong)',
  'var(--color-success-hover)',
]

const tooltipStyle = {
  backgroundColor: 'var(--color-surface)',
  border: '1px solid var(--color-line-strong)',
  borderRadius: '0.75rem',
  color: 'var(--color-fg)',
  fontSize: '12px',
}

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
  data,
  valueFormatter = compactNumber,
}: {
  title: string
  description?: string
  data: MetricDatum[]
  valueFormatter?: (value: number) => string
}) {
  const visibleData = data.filter((entry) => entry.value > 0)

  return (
    <ChartPanel title={title} description={description}>
      {visibleData.length === 0 ? (
        <NoChartData />
      ) : (
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={visibleData}
                dataKey="value"
                nameKey="label"
                innerRadius="56%"
                outerRadius="78%"
                paddingAngle={3}
                stroke="none"
                isAnimationActive={shouldAnimateChart()}
                animationDuration={1000}
                animationEasing="ease-out"
              >
                {visibleData.map((entry, index) => (
                  <Cell
                    key={`${entry.label}-${index}`}
                    fill={entry.color || CHART_COLORS[index % CHART_COLORS.length]}
                  />
                ))}
              </Pie>
              <Tooltip formatter={(value) => valueFormatter(Number(value))} contentStyle={tooltipStyle} />
              <Legend
                verticalAlign="bottom"
                height={30}
                wrapperStyle={{ color: 'var(--color-fg-soft)', fontSize: 11 }}
              />
            </PieChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartPanel>
  )
}

export function RevenueSparkline({
  data,
  groupBy = 'month',
}: {
  data: Array<{ key: string; revenue: number }>
  groupBy?: StatsGroupBy
}) {
  if (data.length < 2) return null

  return (
    <div className="h-32 w-full" aria-label={`Biểu đồ doanh thu thuần theo ${GROUP_BY_LABEL[groupBy]}`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
          <defs>
            <linearGradient id="dashboardRevenueFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-success)" stopOpacity={0.3} />
              <stop offset="100%" stopColor="var(--color-success)" stopOpacity={0} />
            </linearGradient>
          </defs>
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
          />
          <XAxis
            dataKey="key"
            tick={axisTick}
            tickFormatter={(key) => formatBucketAxis(String(key), groupBy)}
            interval={Math.max(0, Math.ceil(data.length / 6) - 1)}
            padding={{ left: 20, right: 20 }}
            axisLine={false}
            tickLine={false}
          />
          <Area
            type="monotone"
            dataKey="revenue"
            name="Doanh thu"
            stroke="var(--color-success)"
            strokeWidth={2.5}
            fill="url(#dashboardRevenueFill)"
            isAnimationActive={shouldAnimateChart()}
            animationDuration={1400}
            animationEasing="ease-out"
          />
        </AreaChart>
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