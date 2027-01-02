import { CheckCircle2, ExternalLink, Save, Send } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Badge, type BadgeTone } from '../ui/Badge'
import { projectService } from '../../services/projectService'
import type { Project, ProjectAcceptanceStatus } from '../../types/project'
import { getApiErrorMessage } from '../../utils/apiError'

const ACCEPTANCE_META: Record<ProjectAcceptanceStatus, { label: string; tone: BadgeTone }> = {
  NONE: { label: 'Chưa gửi nghiệm thu', tone: 'neutral' },
  AWAITING_ACCEPTANCE: { label: 'Chờ khách nghiệm thu', tone: 'warning' },
  ACCEPTED: { label: 'Khách đã nghiệm thu', tone: 'success' },
  REVISION_REQUESTED: { label: 'Khách yêu cầu chỉnh sửa', tone: 'danger' },
}

export function ProjectHandoverCard({
  project,
  canEdit,
  onUpdated,
}: {
  project: Project
  canEdit: boolean
  onUpdated: () => void
}) {
  const initial = project.handover
  const [summary, setSummary] = useState(initial?.summary || '')
  const [liveUrl, setLiveUrl] = useState(initial?.liveUrl || '')
  const [previewUrl, setPreviewUrl] = useState(initial?.previewUrl || '')
  const [docsUrl, setDocsUrl] = useState(initial?.docsUrl || '')
  const [publicProgressEnabled, setPublicProgressEnabled] = useState(
    initial?.publicProgressEnabled !== false
  )
  const [saving, setSaving] = useState(false)

  const status: ProjectAcceptanceStatus = initial?.acceptanceStatus || 'NONE'
  const meta = ACCEPTANCE_META[status]

  const submit = async (readyForAcceptance: boolean) => {
    setSaving(true)
    try {
      await projectService.updateHandover(project._id, {
        summary: summary.trim(),
        liveUrl: liveUrl.trim(),
        previewUrl: previewUrl.trim(),
        docsUrl: docsUrl.trim(),
        publicProgressEnabled,
        readyForAcceptance,
      })
      toast.success(
        readyForAcceptance
          ? 'Đã gửi bàn giao & thông báo mời khách nghiệm thu.'
          : 'Đã lưu thông tin bàn giao.'
      )
      onUpdated()
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Không lưu được thông tin bàn giao.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="surface space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-fg">Bàn giao &amp; Nghiệm thu cho khách</h2>
            <Badge tone={meta.tone} size="sm">
              {meta.label}
            </Badge>
          </div>
          <p className="mt-1 text-xs text-fg-muted">
            Chỉ chia sẻ đường dẫn công khai và hướng dẫn bàn giao (không lưu mật khẩu thô tại đây).
          </p>
        </div>
        {initial?.deliveredAt && (
          <p className="text-xs text-fg-muted">
            Gửi lúc {new Date(initial.deliveredAt).toLocaleString('vi-VN')}
            {initial.deliveredByName ? ` bởi ${initial.deliveredByName}` : ''}
          </p>
        )}
      </div>

      {status === 'ACCEPTED' && initial?.acceptedAt && (
        <div className="flex items-center gap-2 rounded-xl border border-success/30 bg-success/10 px-3.5 py-2.5 text-xs text-success">
          <CheckCircle2 className="size-4 shrink-0" aria-hidden />
          <span>Khách hàng đã xác nhận nghiệm thu vào {new Date(initial.acceptedAt).toLocaleString('vi-VN')}.</span>
        </div>
      )}

      {status === 'REVISION_REQUESTED' && (
        <div className="alert-warning space-y-1 text-xs">
          <p className="font-semibold">Khách hàng yêu cầu chỉnh sửa bàn giao:</p>
          {initial?.revisionNote && <p>{initial.revisionNote}</p>}
          {initial?.revisionTicketId && (
            <Link
              to={`/tickets/${initial.revisionTicketId}`}
              className="inline-flex items-center gap-1 font-semibold underline"
            >
              Mở ticket yêu cầu chỉnh sửa
              <ExternalLink className="size-3" aria-hidden />
            </Link>
          )}
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-3">
        <label className="grid gap-1 text-xs font-medium text-fg-soft">
          Link website chính thức
          <input
            type="url"
            disabled={!canEdit || saving}
            value={liveUrl}
            onChange={(e) => setLiveUrl(e.target.value)}
            placeholder="https://example.com"
            className="field h-9 text-xs"
          />
        </label>
        <label className="grid gap-1 text-xs font-medium text-fg-soft">
          Link xem trước (staging)
          <input
            type="url"
            disabled={!canEdit || saving}
            value={previewUrl}
            onChange={(e) => setPreviewUrl(e.target.value)}
            placeholder="https://preview.example.com"
            className="field h-9 text-xs"
          />
        </label>
        <label className="grid gap-1 text-xs font-medium text-fg-soft">
          Link tài liệu hướng dẫn
          <input
            type="url"
            disabled={!canEdit || saving}
            value={docsUrl}
            onChange={(e) => setDocsUrl(e.target.value)}
            placeholder="https://docs.example.com"
            className="field h-9 text-xs"
          />
        </label>
      </div>

      <label className="grid gap-1 text-xs font-medium text-fg-soft">
        Nội dung bàn giao cho khách hàng
        <textarea
          rows={3}
          maxLength={2000}
          disabled={!canEdit || saving}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="Tóm tắt các hạng mục đã hoàn thiện, hướng dẫn kiểm tra..."
          className="field text-xs"
        />
      </label>

      <label className="flex items-center gap-2 text-xs text-fg-soft">
        <input
          type="checkbox"
          disabled={!canEdit || saving}
          checked={publicProgressEnabled}
          onChange={(e) => setPublicProgressEnabled(e.target.checked)}
        />
        Hiển thị % tiến độ tổng hợp từ Workspace liên kết cho khách (không lộ tên thẻ/nội dung nội bộ)
      </label>

      {canEdit && project.status !== 'CANCELLED' && (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
          <button
            type="button"
            disabled={saving}
            onClick={() => void submit(false)}
            className="btn btn-ghost text-xs"
          >
            <Save className="size-3.5 shrink-0" aria-hidden />
            <span>{saving ? 'Đang lưu...' : 'Lưu thông tin'}</span>
          </button>
          <button
            type="button"
            disabled={saving || project.status === 'DRAFT'}
            onClick={() => void submit(true)}
            title={
              project.status === 'DRAFT'
                ? 'Dự án chưa thanh toán hóa đơn ban đầu'
                : 'Gửi kết quả và mời khách xác nhận nghiệm thu'
            }
            className="btn btn-primary text-xs"
          >
            <Send className="size-3.5 shrink-0" aria-hidden />
            <span>Gửi khách nghiệm thu</span>
          </button>
        </div>
      )}
    </section>
  )
}
