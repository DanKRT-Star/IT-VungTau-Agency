import { AlertTriangle, Star } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Reveal } from '../components/Animation/Reveal'
import { Badge } from '../components/ui/Badge'
import { PaginationBar } from '../components/ui/PaginationBar'
import { SegmentedTabs } from '../components/ui/SegmentedTabs'
import {
  reviewService,
  type ReviewsSummary,
  type StaffReviewItem,
} from '../services/reviewService'
import type { PaginationMeta } from '../types/pagination'
import { getApiErrorMessage } from '../utils/apiError'

type FilterTab = 'all' | 'PROJECT' | 'TICKET' | 'low'

const TABS: { value: FilterTab; label: string }[] = [
  { value: 'all', label: 'Tất cả' },
  { value: 'PROJECT', label: 'Dự án' },
  { value: 'TICKET', label: 'Ticket' },
  { value: 'low', label: 'Cần chú ý (≤ 2★)' },
]

function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value} trên 5 sao`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={`size-3.5 ${
            star <= value ? 'fill-warning text-warning' : 'text-fg-muted/35'
          }`}
          aria-hidden
        />
      ))}
    </span>
  )
}

export function ReviewsPage() {
  const [searchParams] = useSearchParams()
  const flaggedLowParam = searchParams.get('flaggedLow') === 'true'
  const [tab, setTab] = useState<FilterTab>(() => (flaggedLowParam ? 'low' : 'all'))
  const [prevFlaggedLow, setPrevFlaggedLow] = useState(flaggedLowParam)
  const [page, setPage] = useState(1)
  if (flaggedLowParam !== prevFlaggedLow) {
    setPrevFlaggedLow(flaggedLowParam)
    setTab(flaggedLowParam ? 'low' : 'all')
    setPage(1)
  }
  const [reviews, setReviews] = useState<StaffReviewItem[]>([])
  const [pagination, setPagination] = useState<PaginationMeta | null>(null)
  const [summary, setSummary] = useState<ReviewsSummary>({
    total: 0,
    avgResultRating: null,
    avgStaffRating: null,
    lowCount: 0,
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoading(true)
      setError(null)
      try {
        const res = await reviewService.fetchReviews({
          page,
          pageSize: 20,
          ...(tab === 'PROJECT' || tab === 'TICKET' ? { targetType: tab } : {}),
          ...(tab === 'low' ? { flaggedLow: true } : {}),
        })
        if (!active) return
        setReviews(res.data)
        setPagination(res.pagination)
        if (res.pagination?.summary) setSummary(res.pagination.summary)
      } catch (err) {
        if (!active) return
        setError(getApiErrorMessage(err, 'Không tải được danh sách đánh giá khách hàng.'))
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [page, tab])

  return (
    <div className="min-w-0 space-y-5">
      <Reveal>
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-fg sm:text-2xl">
            Đánh giá khách hàng
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            Phản hồi của khách hàng sau khi nghiệm thu dự án hoặc hoàn thành ticket (mặc định chỉ
            xem đánh giá liên quan đến mình; Admin hoặc người có quyền &ldquo;Xem &amp; xuất KPI của
            mọi nhân sự&rdquo; xem toàn bộ).
          </p>
        </div>
      </Reveal>

      <Reveal delay={40}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="surface p-4">
            <p className="text-xs text-fg-muted">Tổng lượt đánh giá</p>
            <p className="mt-1 text-2xl font-semibold text-fg tabular-nums">{summary.total}</p>
          </div>
          <div className="surface p-4">
            <p className="text-xs text-fg-muted">Điểm kết quả TB</p>
            <p className="mt-1 text-2xl font-semibold text-warning tabular-nums">
              {summary.avgResultRating === null ? '—' : `${summary.avgResultRating}★`}
            </p>
          </div>
          <div className="surface p-4">
            <p className="text-xs text-fg-muted">Điểm nhân sự TB</p>
            <p className="mt-1 text-2xl font-semibold text-success tabular-nums">
              {summary.avgStaffRating === null ? '—' : `${summary.avgStaffRating}★`}
            </p>
          </div>
          <div className="surface p-4">
            <p className="text-xs text-fg-muted">Cần chú ý (≤ 2★)</p>
            <p className="mt-1 text-2xl font-semibold text-danger tabular-nums">{summary.lowCount}</p>
          </div>
        </div>
      </Reveal>

      <Reveal delay={60}>
        <SegmentedTabs
          size="sm"
          options={TABS}
          value={tab}
          onChange={(next) => {
            setTab(next)
            setPage(1)
          }}
          ariaLabel="Lọc đánh giá khách hàng"
        />
      </Reveal>

      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-3" role="status" aria-label="Đang tải đánh giá">
          <div className="shimmer h-28 rounded-xl" />
          <div className="shimmer h-28 rounded-xl" />
        </div>
      ) : reviews.length === 0 ? (
        <div className="surface p-10 text-center text-sm text-fg-muted">
          Chưa có đánh giá nào phù hợp bộ lọc hiện tại.
        </div>
      ) : (
        <Reveal delay={80}>
          <div className="space-y-3">
            {reviews.map((review) => {
              const targetLink =
                review.targetType === 'PROJECT'
                  ? `/projects/${review.targetId}`
                  : `/tickets/${review.targetId}`
              return (
                <article key={review._id} className="surface space-y-3 p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={review.targetType === 'PROJECT' ? 'brand' : 'info'} size="sm">
                          {review.targetType === 'PROJECT' ? 'Dự án' : 'Ticket'}
                        </Badge>
                        {review.flaggedLow && (
                          <Badge tone="danger" size="sm">
                            <AlertTriangle className="mr-1 inline size-3" aria-hidden />
                            Đánh giá thấp
                          </Badge>
                        )}
                        <Link
                          to={targetLink}
                          className="truncate text-sm font-semibold text-fg hover:text-primary hover:underline"
                        >
                          {review.targetName || 'Chi tiết'}
                        </Link>
                      </div>
                      <p className="text-xs text-fg-muted">
                        Khách hàng:{' '}
                        <strong className="text-fg-soft">
                          {review.customer?.fullName || 'Khách hàng'}
                        </strong>
                        {' · '}
                        {new Date(review.createdAt).toLocaleString('vi-VN')}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <div className="flex items-center gap-1.5">
                        <span className="text-fg-muted">Kết quả:</span>
                        <Stars value={review.resultRating} />
                      </div>
                      {review.staffRating !== null && review.primaryStaffName && (
                        <div className="flex items-center gap-1.5">
                          <span className="text-fg-muted">{review.primaryStaffName}:</span>
                          <Stars value={review.staffRating} />
                        </div>
                      )}
                      {review.supportStaffRating !== null && review.supportStaffName && (
                        <div className="flex items-center gap-1.5">
                          <span className="text-fg-muted">{review.supportStaffName}:</span>
                          <Stars value={review.supportStaffRating} />
                        </div>
                      )}
                    </div>
                  </div>

                  {review.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {review.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full border border-line bg-subtle px-2.5 py-0.5 text-[11px] font-medium text-fg-soft"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}

                  {review.comment && (
                    <p className="rounded-lg border border-line/70 bg-subtle/40 px-3 py-2 text-sm whitespace-pre-wrap text-fg-soft">
                      {review.comment}
                    </p>
                  )}

                  {review.allowPublicQuote && (
                    <p className="text-[11px] text-success">
                      ✓ Khách cho phép trích dẫn làm phản hồi công khai.
                    </p>
                  )}
                </article>
              )
            })}
          </div>
        </Reveal>
      )}

      {pagination && (
        <PaginationBar
          pagination={pagination}
          loading={loading}
          itemLabel="đánh giá"
          onPageChange={setPage}
        />
      )}
    </div>
  )
}

export default ReviewsPage
