import { lazy, Suspense, type ComponentProps } from 'react'
import { InView } from '../Dashboard/animation' // import thẳng file, tránh vòng lặp qua Dashboard/index.ts
export { ChartPanel } from './ChartPanel'

const LazyMetricBarChart = lazy(() =>
  import('./MetricChartsImpl').then((module) => ({ default: module.MetricBarChart }))
)
const LazyMetricDonutChart = lazy(() =>
  import('./MetricChartsImpl').then((module) => ({ default: module.MetricDonutChart }))
)
const LazyRevenueSparkline = lazy(() =>
  import('./MetricChartsImpl').then((module) => ({ default: module.RevenueSparkline }))
)
const LazyRevenueProfitChart = lazy(() =>
  import('./MetricChartsImpl').then((module) => ({ default: module.RevenueProfitChart }))
)

// Tải sẵn chunk recharts ngay khi module này được nạp, để lúc cuộn tới không phải chờ
void import('./MetricChartsImpl')

function ChartLoading() {
  return (
    <div className="surface min-w-0 p-5" aria-hidden="true">
      <div className="shimmer mb-4 h-4 w-44 rounded" />
      <div className="shimmer h-56 rounded-lg" />
    </div>
  )
}

export function MetricBarChart(props: ComponentProps<typeof LazyMetricBarChart>) {
  return (
    <Suspense fallback={<ChartLoading />}>
      <LazyMetricBarChart {...props} />
    </Suspense>
  )
}

export function MetricDonutChart(props: ComponentProps<typeof LazyMetricDonutChart>) {
  return (
    <Suspense fallback={<ChartLoading />}>
      <LazyMetricDonutChart {...props} />
    </Suspense>
  )
}

export function RevenueSparkline(props: ComponentProps<typeof LazyRevenueSparkline>) {
  return (
    <InView minHeight={128}>
      <Suspense fallback={<div className="shimmer h-32 rounded-lg" />}>
        <LazyRevenueSparkline {...props} />
      </Suspense>
    </InView>
  )
}

export function RevenueProfitChart(props: ComponentProps<typeof LazyRevenueProfitChart>) {
  return (
    <InView minHeight={288}>
      <Suspense fallback={<div className="shimmer h-72 rounded-lg" />}>
        <LazyRevenueProfitChart {...props} />
      </Suspense>
    </InView>
  )
}