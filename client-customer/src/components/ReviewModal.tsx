import { Check, Loader2, Send, Star, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { PortalModal } from './PortalModal'
import { portalService } from '../services/portalService'
import type { PortalReview } from '../types/portal'
import { getApiErrorMessage, getErrorStatus } from '../utils/apiError'

type TagTone = 'positive' | 'constructive'

const REVIEW_TAGS: { label: string; tone: TagTone }[] = [
  { label: 'Nhanh gọn', tone: 'positive' },
  { label: 'Nhiệt tình', tone: 'positive' },
  { label: 'Đúng yêu cầu', tone: 'positive' },
  { label: 'Giao diện đẹp', tone: 'positive' },
  { label: 'Chậm tiến độ', tone: 'constructive' },
  { label: 'Cần cải thiện giao tiếp', tone: 'constructive' },
  { label: 'Chưa đúng mong đợi', tone: 'constructive' },
]

const RATING_META: Record<number, { label: string; badgeClass: string }> = {
  1: {
    label: 'Chưa hài lòng',
    badgeClass: 'border-danger/35 bg-danger/12 text-danger',
  },
  2: {
    label: 'Cần cải thiện',
    badgeClass: 'border-danger/30 bg-danger/10 text-danger',
  },
  3: {
    label: 'Bình thường',
    badgeClass: 'border-warning/40 bg-warning/15 text-fg',
  },
  4: {
    label: 'Hài lòng',
    badgeClass: 'border-primary/40 bg-primary/12 text-fg',
  },
  5: {
    label: 'Rất hài lòng',
    badgeClass: 'border-primary/45 bg-primary/15 text-fg',
  },
}

const getInitials = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'NV'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

function StarRow({
  ariaLabel,
  value,
  onChange,
  size = 'md',
  allowClear = false,
}: {
  ariaLabel: string
  value: number
  onChange: (rating: number) => void
  size?: 'md' | 'lg'
  allowClear?: boolean
}) {
  const [hovered, setHovered] = useState(0)
  const displayValue = hovered || value
  const iconCls = size === 'lg' ? 'size-8 sm:size-9' : 'size-5'
  const btnCls = size === 'lg' ? 'rounded-xl p-1.5 sm:p-2' : 'rounded-lg p-1'

  return (
    <div
      className={`inline-flex items-center ${size === 'lg' ? 'gap-1 sm:gap-1.5' : 'gap-0.5'}`}
      role="radiogroup"
      aria-label={ariaLabel}
      onMouseLeave={() => setHovered(0)}
    >
      {[1, 2, 3, 4, 5].map((star) => {
        const active = star <= displayValue
        return (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={value === star}
            aria-label={`${star} sao`}
            onMouseEnter={() => setHovered(star)}
            onFocus={() => setHovered(star)}
            onBlur={() => setHovered(0)}
            onClick={() => onChange(allowClear && value === star ? 0 : star)}
            className={`${btnCls} transition-transform duration-150 hover:scale-110 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary`}
          >
            <Star
              className={`${iconCls} transition-colors duration-150 ${
                active
                  ? 'fill-warning text-warning drop-shadow-[0_2px_6px_rgba(249,178,51,0.35)]'
                  : 'text-fg-muted/35 hover:text-warning/60'
              }`}
              aria-hidden
            />
          </button>
        )
      })}
    </div>
  )
}

function StaffRatingRow({
  roleLabel,
  staffName,
  value,
  onChange,
  optional = false,
}: {
  roleLabel: string
  staffName: string
  value: number
  onChange: (rating: number) => void
  optional?: boolean
}) {
  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-subtle/45 px-3.5 py-3 transition-colors sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <span
          aria-hidden
          className="flex size-9 shrink-0 items-center justify-center rounded-full border border-primary/25 bg-primary/12 text-xs font-semibold text-primary"
        >
          {getInitials(staffName)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-fg">{staffName}</p>
          <p className="text-[11px] text-fg-muted">
            {roleLabel}
            {optional ? ' · Tùy chọn' : ''}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2.5 pl-12 sm:justify-end sm:pl-0">
        <StarRow
          ariaLabel={`${roleLabel} (${staffName})`}
          value={value}
          onChange={onChange}
          size="md"
          allowClear={optional}
        />
        <span className="min-w-10 text-right text-xs font-semibold text-fg-soft tabular-nums">
          {value > 0 ? `${value}/5` : '—'}
        </span>
      </div>
    </div>
  )
}

interface Props {
  targetType: 'PROJECT' | 'TICKET'
  targetId: string
  targetName: string
  primaryStaffName?: string
  supportStaffName?: string
  onClose: () => void
  onSubmitted: (review: PortalReview) => void
}

export function ReviewModal({
  targetType,
  targetId,
  targetName,
  primaryStaffName,
  supportStaffName,
  onClose,
  onSubmitted,
}: Props) {
  const titleId = useId()
  const submittingRef = useRef(false)
  const [resultRating, setResultRating] = useState(5)
  const [staffRating, setStaffRating] = useState(0)
  const [supportStaffRating, setSupportStaffRating] = useState(0)
  const [tags, setTags] = useState<string[]>([])
  const [comment, setComment] = useState('')
  const [allowPublicQuote, setAllowPublicQuote] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const title = targetType === 'PROJECT' ? 'Đánh giá dự án' : 'Đánh giá xử lý yêu cầu'
  const meta = RATING_META[resultRating]

  const toggleTag = (tag: string) => {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submittingRef.current) return
    if (resultRating < 1 || resultRating > 5) {
      setError('Vui lòng chọn số sao cho kết quả thực hiện.')
      return
    }
    submittingRef.current = true
    setSubmitting(true)
    setError(null)
    try {
      const review = await portalService.submitReview({
        targetType,
        targetId,
        resultRating,
        staffRating: primaryStaffName && staffRating > 0 ? staffRating : null,
        supportStaffRating: supportStaffName && supportStaffRating > 0 ? supportStaffRating : null,
        tags,
        comment: comment.trim(),
        allowPublicQuote,
      })
      toast.success('Cảm ơn bạn đã gửi đánh giá!')
      onSubmitted(review)
    } catch (err) {
      const status = getErrorStatus(err)
      if (status === 409) {
        toast.info('Mục này đã được đánh giá trước đó.')
        onClose()
        return
      }
      setError(getApiErrorMessage(err, 'Không gửi được đánh giá.'))
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return (
    <PortalModal
      title={title}
      ariaLabelledBy={titleId}
      showHeader={false}
      maxWidth="max-w-xl"
      busy={submitting}
      onClose={onClose}
    >
      {/* Header nổi bật có dải màu thương hiệu nhẹ */}
      <div className="relative flex items-start justify-between gap-3 border-b border-line bg-linear-to-br from-primary/12 via-warning/8 to-transparent px-5 pt-5 pb-4 sm:px-6">
        <div className="flex min-w-0 items-start gap-3.5">
          <div
            aria-hidden
            className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-warning/35 bg-warning/15 text-warning shadow-xs"
          >
            <Star className="size-5 fill-warning" />
          </div>
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold tracking-tight text-fg sm:text-lg">
              {title}
            </h2>
            <p className="mt-0.5 text-xs text-fg-soft wrap-break-word">{targetName}</p>
          </div>
        </div>

        <button
          type="button"
          disabled={submitting}
          onClick={onClose}
          aria-label="Đóng"
          className="btn btn-ghost size-8 shrink-0 rounded-full px-0 py-0"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)}>
        <div className="space-y-5 px-5 py-5 sm:px-6">
          {error && (
            <div role="alert" className="alert-error py-2.5 text-xs">
              {error}
            </div>
          )}

          {/* Khối chấm điểm tổng thể */}
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-subtle/55 px-4 py-5 text-center">
            <p className="text-xs font-medium text-fg-soft sm:text-[13px]">
              Mức độ hài lòng về kết quả thực hiện <span className="text-danger">*</span>
            </p>
            <StarRow
              ariaLabel="Mức độ hài lòng về kết quả thực hiện"
              value={resultRating}
              onChange={setResultRating}
              size="lg"
            />
            {meta && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${meta.badgeClass}`}
              >
                <span className="tabular-nums">{resultRating}/5</span>
                <span aria-hidden>·</span>
                <span>{meta.label}</span>
              </span>
            )}
          </div>

          {/* Đánh giá nhân sự */}
          {(primaryStaffName || supportStaffName) && (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-fg">Đánh giá đội ngũ thực hiện</p>
              <div className="space-y-2">
                {primaryStaffName && (
                  <StaffRatingRow
                    roleLabel="Nhân viên phụ trách"
                    staffName={primaryStaffName}
                    value={staffRating}
                    onChange={setStaffRating}
                    optional
                  />
                )}
                {supportStaffName && (
                  <StaffRatingRow
                    roleLabel="Kinh doanh hỗ trợ"
                    staffName={supportStaffName}
                    value={supportStaffRating}
                    onChange={setSupportStaffRating}
                    optional
                  />
                )}
              </div>
            </div>
          )}

          {/* Nhận xét nhanh */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-fg">Nhận xét nhanh</p>
              {tags.length > 0 && (
                <span className="text-[11px] font-medium text-fg-muted tabular-nums">
                  Đã chọn {tags.length}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {REVIEW_TAGS.map(({ label, tone }) => {
                const selected = tags.includes(label)
                const selectedCls =
                  tone === 'positive'
                    ? 'border-primary/60 bg-primary/15 text-fg shadow-xs'
                    : 'border-warning/60 bg-warning/15 text-fg shadow-xs'
                return (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleTag(label)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                      selected
                        ? selectedCls
                        : 'border-line bg-subtle/40 text-fg-soft hover:border-line-strong hover:bg-hover hover:text-fg'
                    }`}
                  >
                    {selected && (
                      <Check
                        className={`size-3.5 shrink-0 ${
                          tone === 'positive' ? 'text-primary' : 'text-warning'
                        }`}
                        aria-hidden
                      />
                    )}
                    <span>{label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Chia sẻ thêm */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="review-comment" className="text-xs font-semibold text-fg">
                Chia sẻ thêm <span className="font-normal text-fg-muted">(tùy chọn)</span>
              </label>
              <span className="text-[11px] text-fg-muted tabular-nums">
                {comment.length}/1000
              </span>
            </div>
            <textarea
              id="review-comment"
              rows={3}
              maxLength={1000}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={
                resultRating <= 2
                  ? 'Hãy cho bên mình biết điều chưa ổn để khắc phục nhanh nhất...'
                  : 'Điểm bạn hài lòng hoặc điều bên mình có thể làm tốt hơn...'
              }
              className="field min-h-24 resize-y rounded-xl leading-relaxed"
            />
          </div>

          {/* Cho phép trích dẫn */}
          <label
            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors ${
              allowPublicQuote
                ? 'border-primary/45 bg-primary/8'
                : 'border-line bg-subtle/35 hover:bg-hover/50'
            }`}
          >
            <input
              type="checkbox"
              checked={allowPublicQuote}
              onChange={(e) => setAllowPublicQuote(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 rounded"
            />
            <span className="min-w-0 space-y-0.5">
              <span className="block text-xs font-medium text-fg">
                Cho phép trích dẫn phản hồi công khai
              </span>
              <span className="block text-[11px] leading-relaxed text-fg-muted">
                IT VungTau Agency có thể sử dụng nhận xét này làm phản hồi khách hàng.
              </span>
            </span>
          </label>
        </div>

        {/* Footer cố định khi cuộn */}
        <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface/95 px-5 py-3.5 backdrop-blur-md sm:px-6">
          <p className="hidden text-[11px] text-fg-muted sm:block">
            Mỗi {targetType === 'PROJECT' ? 'dự án' : 'yêu cầu'} được gửi đánh giá 1 lần.
          </p>
          <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="btn btn-ghost flex-1 sm:flex-none"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="btn btn-primary flex-1 sm:flex-none"
            >
              {submitting ? (
                <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden />
              ) : (
                <Send className="size-4 shrink-0" aria-hidden />
              )}
              <span>{submitting ? 'Đang gửi...' : 'Gửi đánh giá'}</span>
            </button>
          </div>
        </div>
      </form>
    </PortalModal>
  )
}
