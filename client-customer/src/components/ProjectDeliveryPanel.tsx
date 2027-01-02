import {
  CheckCircle2,
  ExternalLink,
  FileText,
  Globe,
  MessageSquarePlus,
  Star,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { portalService } from '../services/portalService'
import type { PortalProject } from '../types/portal'
import { getApiErrorMessage } from '../utils/apiError'
import { formatDate } from '../utils/format'
import { isSafeHttpUrl } from '../utils/url'

const STEPS = [
  { key: 'paid', label: 'Thanh toán' },
  { key: 'progress', label: 'Triển khai' },
  { key: 'handover', label: 'Nghiệm thu' },
  { key: 'done', label: 'Hoàn tất' },
] as const

const getStepIndex = (project: PortalProject): number => {
  if (project.status === 'DRAFT') return -1
  if (project.status === 'COMPLETED') return 4
  const acc = project.handover?.acceptanceStatus
  if (acc === 'ACCEPTED') return 3
  if (acc === 'AWAITING_ACCEPTANCE' || acc === 'REVISION_REQUESTED') return 2
  return 1
}

interface Props {
  project: PortalProject
  onAccepted: (updated: PortalProject) => void
  onRevisionCreated: (ticketId: string) => void
  onOpenReview: () => void
}

export function ProjectDeliveryPanel({
  project,
  onAccepted,
  onRevisionCreated,
  onOpenReview,
}: Props) {
  const [accepting, setAccepting] = useState(false)
  const [confirmAccept, setConfirmAccept] = useState(false)
  const [showRevision, setShowRevision] = useState(false)
  const [revisionNote, setRevisionNote] = useState('')
  const [sendingRevision, setSendingRevision] = useState(false)
  const acceptingRef = useRef(false)
  const sendingRevisionRef = useRef(false)

  if (project.status === 'CANCELLED') return null

  const handover = project.handover
  const progress = project.publicProgress
  const stepIndex = getStepIndex(project)
  const canReview =
    !project.review &&
    (project.status === 'COMPLETED' || handover?.acceptanceStatus === 'ACCEPTED')
  const hasLinks =
    isSafeHttpUrl(handover?.liveUrl) ||
    isSafeHttpUrl(handover?.previewUrl) ||
    isSafeHttpUrl(handover?.docsUrl)
  const showHandoverBox =
    Boolean(handover?.summary) ||
    hasLinks ||
    (handover?.acceptanceStatus && handover.acceptanceStatus !== 'NONE')

  const handleAccept = async () => {
    if (acceptingRef.current) return
    acceptingRef.current = true
    setAccepting(true)
    try {
      const updated = await portalService.acceptProject(project._id)
      toast.success('Đã xác nhận nghiệm thu dự án! Mời bạn gửi đánh giá.')
      setConfirmAccept(false)
      onAccepted(updated)
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Không thể xác nhận nghiệm thu.'))
    } finally {
      acceptingRef.current = false
      setAccepting(false)
    }
  }

  const handleRevision = async (e: React.FormEvent) => {
    e.preventDefault()
    if (sendingRevisionRef.current) return
    if (!revisionNote.trim()) {
      toast.error('Vui lòng mô tả nội dung cần chỉnh sửa.')
      return
    }
    sendingRevisionRef.current = true
    setSendingRevision(true)
    try {
      const res = await portalService.requestProjectRevision(project._id, revisionNote.trim())
      toast.success(`Đã tạo yêu cầu chỉnh sửa ${res.ticketNumber}`)
      setShowRevision(false)
      setRevisionNote('')
      onRevisionCreated(res.ticketId)
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Không gửi được yêu cầu chỉnh sửa.'))
    } finally {
      sendingRevisionRef.current = false
      setSendingRevision(false)
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-line bg-subtle/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-fg">Tiến độ triển khai &amp; bàn giao</p>
        {project.review ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning/10 px-2.5 py-0.5 text-xs font-medium text-warning">
            <Star className="size-3 fill-warning" aria-hidden />
            Đã đánh giá {project.review.resultRating}/5
          </span>
        ) : canReview ? (
          <button type="button" onClick={onOpenReview} className="btn btn-primary py-1.5 text-xs">
            <Star className="size-3.5 shrink-0" aria-hidden />
            <span>Đánh giá dự án</span>
          </button>
        ) : null}
      </div>

      {/* Timeline 4 bước */}
      <ol className="grid grid-cols-4 gap-2">
        {STEPS.map((step, idx) => {
          const done = stepIndex > idx
          const current = stepIndex === idx
          return (
            <li key={step.key} className="min-w-0 space-y-1">
              <div
                className={`h-1.5 rounded-full transition-colors ${
                  done
                    ? 'bg-success'
                    : current
                      ? 'bg-primary'
                      : 'bg-line'
                }`}
              />
              <p
                className={`truncate text-[11px] font-medium ${
                  done
                    ? 'text-success'
                    : current
                      ? 'text-primary'
                      : 'text-fg-muted'
                }`}
              >
                {step.label}
              </p>
            </li>
          )
        })}
      </ol>

      {progress && progress.totalCards > 0 && project.status !== 'DRAFT' && (
        <div className="space-y-1 text-xs">
          <div className="flex items-center justify-between text-fg-soft">
            <span>Tiến độ hạng mục công việc</span>
            <span className="font-semibold text-fg tabular-nums">{progress.progressPct}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-line/70">
            <div
              className="grow-x h-full rounded-full bg-primary"
              style={{ width: `${progress.progressPct}%` }}
            />
          </div>
        </div>
      )}

      {showHandoverBox && handover && (
        <div className="space-y-2.5 rounded-lg border border-line bg-surface/70 p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-fg">Kết quả bàn giao</span>
            {handover.deliveredAt && (
              <span className="text-fg-muted">
                Cập nhật {formatDate(handover.deliveredAt)}
                {handover.deliveredByName ? ` bởi ${handover.deliveredByName}` : ''}
              </span>
            )}
          </div>

          {handover.summary && (
            <p className="whitespace-pre-wrap text-fg-soft">{handover.summary}</p>
          )}

          {hasLinks && (
            <div className="flex flex-wrap gap-2">
              {isSafeHttpUrl(handover.liveUrl) && (
                <a
                  href={handover.liveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-ghost py-1.5 text-xs"
                >
                  <Globe className="size-3.5 shrink-0" aria-hidden />
                  <span>Website chính thức</span>
                  <ExternalLink className="size-3 shrink-0" aria-hidden />
                </a>
              )}
              {isSafeHttpUrl(handover.previewUrl) && (
                <a
                  href={handover.previewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-ghost py-1.5 text-xs"
                >
                  <ExternalLink className="size-3.5 shrink-0" aria-hidden />
                  <span>Bản xem trước</span>
                </a>
              )}
              {isSafeHttpUrl(handover.docsUrl) && (
                <a
                  href={handover.docsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-ghost py-1.5 text-xs"
                >
                  <FileText className="size-3.5 shrink-0" aria-hidden />
                  <span>Tài liệu hướng dẫn</span>
                </a>
              )}
            </div>
          )}

          {handover.acceptanceStatus === 'ACCEPTED' && handover.acceptedAt && (
            <p className="inline-flex items-center gap-1.5 font-medium text-success">
              <CheckCircle2 className="size-3.5 shrink-0" aria-hidden />
              Bạn đã xác nhận nghiệm thu vào {formatDate(handover.acceptedAt)}.
            </p>
          )}

          {handover.acceptanceStatus === 'REVISION_REQUESTED' && (
            <div className="space-y-1 text-warning">
              <p className="font-medium">Đã gửi yêu cầu chỉnh sửa bàn giao:</p>
              {handover.revisionNote && <p className="text-fg-soft">{handover.revisionNote}</p>}
              {handover.revisionTicketId && (
                <Link
                  to={`/tickets/${handover.revisionTicketId}`}
                  className="inline-block font-medium text-primary hover:underline"
                >
                  Xem ticket yêu cầu chỉnh sửa →
                </Link>
              )}
            </div>
          )}

          {handover.acceptanceStatus === 'AWAITING_ACCEPTANCE' && (
            <div className="space-y-2 border-t border-line pt-2.5">
              {!confirmAccept ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={accepting || sendingRevision}
                    onClick={() => {
                      setShowRevision(false)
                      setConfirmAccept(true)
                    }}
                    className="btn btn-primary py-1.5 text-xs"
                  >
                    <CheckCircle2 className="size-3.5 shrink-0" aria-hidden />
                    <span>Xác nhận nghiệm thu</span>
                  </button>
                  <button
                    type="button"
                    disabled={accepting || sendingRevision}
                    onClick={() => setShowRevision((prev) => !prev)}
                    className="btn btn-ghost py-1.5 text-xs"
                  >
                    <MessageSquarePlus className="size-3.5 shrink-0" aria-hidden />
                    <span>Yêu cầu chỉnh sửa</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/8 p-3">
                  <p className="font-medium text-fg">
                    Bạn xác nhận đã kiểm tra và đồng ý nghiệm thu kết quả bàn giao?
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={accepting}
                      onClick={() => void handleAccept()}
                      className="btn btn-primary py-1.5 text-xs"
                    >
                      {accepting ? 'Đang xác nhận...' : 'Đồng ý nghiệm thu'}
                    </button>
                    <button
                      type="button"
                      disabled={accepting}
                      onClick={() => setConfirmAccept(false)}
                      className="btn btn-ghost py-1.5 text-xs"
                    >
                      Quay lại
                    </button>
                  </div>
                </div>
              )}

              {showRevision && (
                <form onSubmit={(e) => void handleRevision(e)} className="space-y-2">
                  <div className="space-y-1">
                    <textarea
                      rows={3}
                      maxLength={1000}
                      aria-label="Mô tả nội dung cần chỉnh sửa"
                      value={revisionNote}
                      onChange={(e) => setRevisionNote(e.target.value)}
                      placeholder="Mô tả chi tiết phần cần điều chỉnh..."
                      className="field text-xs"
                    />
                    <p className="text-right text-[11px] text-fg-muted tabular-nums">
                      {revisionNote.length}/1000
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={sendingRevision || !revisionNote.trim()}
                      className="btn btn-primary py-1.5 text-xs"
                    >
                      {sendingRevision ? 'Đang gửi...' : 'Gửi yêu cầu chỉnh sửa'}
                    </button>
                    <button
                      type="button"
                      disabled={sendingRevision}
                      onClick={() => {
                        setShowRevision(false)
                        setRevisionNote('')
                      }}
                      className="btn btn-ghost py-1.5 text-xs"
                    >
                      Hủy
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
