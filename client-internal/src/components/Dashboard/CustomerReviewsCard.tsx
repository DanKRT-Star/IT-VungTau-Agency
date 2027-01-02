import { AlertTriangle, ArrowRight, Star } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { reviewService, type StaffReviewItem } from '../../services/reviewService'
import type { StatsRatingBucket, StatsReviewSummary } from '../../types/stats'
import { getApiErrorMessage } from '../../utils/apiError'
import { MetricDonutChart } from '../charts/MetricCharts'
import { Badge } from '../ui/Badge'
import { SegmentedTabs } from '../ui/SegmentedTabs'
import { Reveal } from './animation'
import { idx } from './helpers'
import { Empty } from './ui'

type ReviewFilter = 'latest' | 'low'
type ChartMode = 'result' | 'staff'

const FILTER_OPTIONS: { value: ReviewFilter; label: string }[] = [
  { value: 'latest', label: 'Mới nhất' },
  { value: 'low', label: 'Cần chú ý (≤ 2★)' },
]

const CHART_MODE_OPTIONS: { value: ChartMode; label: string }[] = [
  { value: 'result', label: 'Kết quả' },
  { value: 'staff', label: 'Nhân sự' },
]

const STAR_COLORS: Record<number, string> = {
  5: 'var(--chart-1)',
  4: 'var(--chart-4)',
  3: 'var(--chart-5)',
  2: 'var(--chart-2)',
  1: 'var(--color-danger)',
}

const toDonutData = (buckets: StatsRatingBucket[] | undefined) =>
  (buckets ?? [])
    .slice()
    .sort((a, b) => b.rating - a.rating)
    .map((bucket) => ({
      label: `${bucket.rating} sao`,
      value: bucket.count,
      color: STAR_COLORS[bucket.rating] || 'var(--chart-3)',
    }))

function Stars({ value, size = 'sm' }: { value: number; size?: 'sm' | 'md' }) {
  const cls = size === 'md' ? 'size-4' : 'size-3.5'
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value} trên 5 sao`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={`${cls} ${
            star <= Math.round(value) ? 'fill-warning text-warning' : 'text-fg-muted/35'
          }`}
          aria-hidden="true"
        />
      ))}
    </span>
  )
}

export function CustomerReviewsCard({
  reviews: periodReviews,
  heading = 'Đánh giá của khách hàng',
  description = 'Phản hồi mới nhất từ dự án đã nghiệm thu và ticket hoàn thành.',
  showAllLink = true,
}: {
  reviews?: StatsReviewSummary
  heading?: string
  description?: string
  showAllLink?: boolean
}) {
  const [filter, setFilter] = useState<ReviewFilter>('latest')
  const [chartMode, setChartMode] = useState<ChartMode>('result')
  const [reviews, setReviews] = useState<StaffReviewItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoading(true)
      setError(null)
      try {
        const res = await reviewService.fetchReviews({
          page: 1,
          pageSize: 4,
          ...(filter === 'low' ? { flaggedLow: true } : {}),
        })
        if (!active) return
        setReviews(res.data)
      } catch (err) {
        if (!active) return
        setError(getApiErrorMessage(err, 'Không tải được đánh giá khách hàng.'))
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [filter])

  const periodStats = periodReviews?.inPeriod
  const lowCountAllTime = periodReviews?.lowCountAllTime ?? 0

  const chartData = useMemo(
    () =>
      toDonutData(
        chartMode === 'result'
          ? periodStats?.ratingDistribution
          : periodStats?.staffRatingDistribution
      ),
    [chartMode, periodStats?.ratingDistribution, periodStats?.staffRatingDistribution]
  )

  const chartTotal = useMemo(
    () => chartData.reduce((sum, entry) => sum + entry.value, 0),
    [chartData]
  )

  const chartAvg =
    chartMode === 'result'
      ? periodStats?.avgResultRating ?? null
      : periodStats?.avgStaffRating ?? null

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* Cột trái: biểu đồ tỷ trọng đánh giá 1★–5★ */}
      <Reveal className="h-full min-w-0 lg:col-span-5">
        <MetricDonutChart
          title="Tỷ trọng đánh giá"
          description={
            chartMode === 'result'
              ? `Phân bổ theo ${chartTotal} lượt đánh giá kết quả trong kỳ`
              : `Phân bổ theo ${chartTotal} lượt đánh giá nhân sự trong kỳ`
          }
          controls={
            <SegmentedTabs<ChartMode>
              size="sm"
              options={CHART_MODE_OPTIONS}
              value={chartMode}
              onChange={setChartMode}
              ariaLabel="Chế độ xem tỷ trọng đánh giá"
            />
          }
          data={chartData}
          showPercent
          valueFormatter={(value) => `${Math.round(value)} lượt`}
          footer={
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5 text-[11px] text-fg-muted">
              <span>
                Điểm TB:{' '}
                <span className="font-semibold text-warning tabular-nums">
                  {chartAvg !== null ? `${chartAvg}/5★` : '—'}
                </span>
                {' · '}
                {chartTotal} lượt
              </span>
              {lowCountAllTime > 0 &&
                (showAllLink ? (
                  <Link
                    to="/reviews?flaggedLow=true"
                    className="font-semibold text-danger hover:underline"
                  >
                    {lowCountAllTime} đánh giá ≤ 2★
                  </Link>
                ) : (
                  <span className="font-semibold text-danger">
                    {lowCountAllTime} đánh giá ≤ 2★
                  </span>
                ))}
            </div>
          }
        />
      </Reveal>

      {/* Cột phải: danh sách phản hồi mới nhất */}
      <Reveal delay={80} className="h-full min-w-0 lg:col-span-7">
        <section className="surface card-hover-frame flex h-full min-w-0 flex-col rounded-2xl p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-fg">{heading}</h2>
                {lowCountAllTime > 0 &&
                  (showAllLink ? (
                    <Link
                      to="/reviews?flaggedLow=true"
                      className="inline-flex items-center gap-1 rounded-full border border-danger/35 bg-danger/10 px-2 py-0.5 text-[11px] font-semibold text-danger transition-colors hover:bg-danger/15"
                    >
                      <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
                      <span>{lowCountAllTime} cần chú ý</span>
                    </Link>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-danger/35 bg-danger/10 px-2 py-0.5 text-[11px] font-semibold text-danger">
                      <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
                      <span>{lowCountAllTime} cần chú ý</span>
                    </span>
                  ))}
              </div>
              <p className="mt-1 text-xs text-fg-muted">{description}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 sm:shrink-0">
              <SegmentedTabs<ReviewFilter>
                size="sm"
                options={FILTER_OPTIONS}
                value={filter}
                onChange={setFilter}
                ariaLabel="Lọc đánh giá khách hàng trên tổng quan"
              />
              {showAllLink && (
                <Link
                  to={filter === 'low' ? '/reviews?flaggedLow=true' : '/reviews'}
                  className="inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap text-primary transition-colors hover:underline"
                >
                  <span>Xem tất cả</span>
                  <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
                </Link>
              )}
            </div>
          </div>

          <div className="mt-4 flex-1">
            {error ? (
              <div role="alert" className="alert-error py-2.5 text-xs">
                {error}
              </div>
            ) : loading ? (
              <div
                className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2"
                role="status"
                aria-label="Đang tải đánh giá khách hàng"
              >
                <div className="shimmer h-28 rounded-xl" />
                <div className="shimmer h-28 rounded-xl" />
              </div>
            ) : reviews.length === 0 ? (
              <Empty
                text={
                  filter === 'low'
                    ? 'Không có đánh giá thấp (≤ 2★) cần chú ý.'
                    : 'Chưa có đánh giá nào từ khách hàng.'
                }
              />
            ) : (
              <ul
                key={filter}
                className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2"
              >
                {reviews.map((review, i) => {
                  const targetLink =
                    review.targetType === 'PROJECT'
                      ? `/projects/${encodeURIComponent(review.targetId)}`
                      : `/tickets/${encodeURIComponent(review.targetId)}`
                  const extraTags = review.tags.length > 3 ? review.tags.length - 3 : 0

                  return (
                    <li
                      key={review._id}
                      style={idx(i)}
                      className={`row-in flex min-w-0 flex-col gap-2.5 rounded-xl border p-3.5 transition-colors ${
                        review.flaggedLow
                          ? 'border-danger/35 bg-danger/5'
                          : 'border-line bg-subtle/45 hover:border-line-strong'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              tone={review.targetType === 'PROJECT' ? 'brand' : 'info'}
                              size="sm"
                            >
                              {review.targetType === 'PROJECT' ? 'Dự án' : 'Ticket'}
                            </Badge>
                            {review.flaggedLow && (
                              <Badge tone="danger" size="sm">
                                ≤ 2★
                              </Badge>
                            )}
                          </div>
                          <Link
                            to={targetLink}
                            className="block truncate text-sm font-semibold text-fg transition-colors hover:text-primary hover:underline"
                          >
                            {review.targetName || 'Chi tiết'}
                          </Link>
                        </div>

                        <div className="flex shrink-0 flex-col items-end gap-0.5">
                          <Stars value={review.resultRating} size="sm" />
                          <span className="text-[11px] text-fg-muted tabular-nums">
                            {new Date(review.createdAt).toLocaleDateString('vi-VN')}
                          </span>
                        </div>
                      </div>

                      {review.comment && (
                        <p className="line-clamp-3 text-xs leading-relaxed text-fg-soft">
                          “{review.comment}”
                        </p>
                      )}

                      {review.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {review.tags.slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full border border-line bg-surface/60 px-2 py-0.5 text-[11px] font-medium text-fg-soft"
                            >
                              {tag}
                            </span>
                          ))}
                          {extraTags > 0 && (
                            <span className="rounded-full border border-line bg-surface/60 px-2 py-0.5 text-[11px] text-fg-muted tabular-nums">
                              +{extraTags}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-2 text-[11px] text-fg-muted">
                        <span className="min-w-0 truncate">
                          KH:{' '}
                          <span className="font-medium text-fg-soft">
                            {review.customer?.fullName || 'Khách hàng'}
                          </span>
                        </span>
                        {review.staffRating !== null && review.primaryStaffName && (
                          <span className="shrink-0 whitespace-nowrap tabular-nums">
                            {review.primaryStaffName}:{' '}
                            <span className="font-semibold text-warning">
                              {review.staffRating}★
                            </span>
                          </span>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </section>
      </Reveal>
    </div>
  )
}
