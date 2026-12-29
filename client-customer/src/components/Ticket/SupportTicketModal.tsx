import { Send, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { portalService } from '../../services/portalService'
import { portalTicketService } from '../../services/portalTicketService'
import type { PortalProject } from '../../types/portal'
import type { PortalTicket } from '../../types/ticket'
import { getApiErrorMessage } from '../../utils/apiError'

interface Props {
  onClose: () => void
  onCreated: (ticket: PortalTicket) => void
}

export function SupportTicketModal({ onClose, onCreated }: Props) {
  const [projects, setProjects] = useState<PortalProject[]>([])
  const [projectId, setProjectId] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    portalService
      .fetchServices()
      .then((res) => {
        if (active) setProjects(res.projects)
      })
      .catch(() => {
        // Không tải được danh sách dự án thì vẫn tạo ticket chung được
      })
    return () => {
      active = false
    }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!title.trim()) {
      setError('Vui lòng nhập tiêu đề yêu cầu.')
      return
    }
    setSubmitting(true)
    try {
      const created = await portalTicketService.createTicket({
        type: 'OTHER',
        ...(projectId ? { projectId } : {}),
        title: title.trim(),
        description: description.trim(),
      })
      toast.success(`Đã gửi yêu cầu ${created.ticketNumber}`)
      onCreated(created)
    } catch (err) {
      setError(getApiErrorMessage(err, 'Không thể gửi yêu cầu'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-canvas/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="surface w-full max-w-lg p-6 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-4 border-b border-line pb-3">
          <div>
            <h2 className="text-base font-semibold text-fg">Gửi yêu cầu hỗ trợ mới</h2>
            <p className="mt-1 text-xs text-fg-muted">
              Đội ngũ phụ trách sẽ tiếp nhận và phản hồi trực tiếp trên ticket này.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="btn btn-ghost"
            aria-label="Đóng"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {error && (
            <div role="alert" className="alert-error py-2 text-xs">
              {error}
            </div>
          )}

          {projects.length > 0 && (
            <div>
              <label className="label" htmlFor="support-project">
                Dự án liên quan (tùy chọn)
              </label>
              <select
                id="support-project"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="field"
              >
                <option value="">-- Không chọn dự án cụ thể --</option>
                {projects.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.projectName}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="label" htmlFor="support-title">
              Tiêu đề *
            </label>
            <input
              id="support-title"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="VD: Cần hỗ trợ kiểm tra chứng chỉ SSL"
              className="field"
            />
          </div>

          <div>
            <label className="label" htmlFor="support-desc">
              Nội dung chi tiết
            </label>
            <textarea
              id="support-desc"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Mô tả chi tiết vấn đề hoặc yêu cầu của bạn..."
              className="field"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <button type="button" onClick={onClose} disabled={submitting} className="btn btn-ghost">
              Hủy
            </button>
            <button type="submit" disabled={submitting} className="btn btn-primary">
              <Send className="size-4 shrink-0" aria-hidden />
              <span>{submitting ? 'Đang gửi...' : 'Gửi yêu cầu'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
