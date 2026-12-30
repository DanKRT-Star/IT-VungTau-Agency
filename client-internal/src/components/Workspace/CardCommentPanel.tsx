import { Send as IconSend } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useCardStore } from '../../stores/useCardStore'
import type { CardCommentItem, ProjectBoardRole } from '../../types/card'

interface CardCommentPanelProps {
  projectId: string
  cardId: string
  comments: CardCommentItem[]
  loadingDetail: boolean
  submitting: boolean
  canComment: boolean
}

const ROLE_BADGE: Record<ProjectBoardRole, string> = {
  ADMIN: 'bg-special/15 text-special',
  LEAD: 'bg-primary/15 text-primary',
  MEMBER: 'bg-success/15 text-success',
}

export function CardCommentPanel({
  projectId,
  cardId,
  comments,
  loadingDetail,
  submitting,
  canComment,
}: CardCommentPanelProps) {
  const { addComment } = useCardStore()
  const [commentText, setCommentText] = useState('')

  const handleSubmitComment = async (e: FormEvent) => {
    e.preventDefault()
    if (!canComment || !commentText.trim()) return
    const ok = await addComment(projectId, cardId, commentText.trim())
    if (ok) setCommentText('')
  }

  return (
    <aside className="flex max-h-[72vh] flex-col rounded-xl border border-line bg-subtle/50 p-4 lg:sticky lg:top-0 lg:self-start lg:col-span-5">
      <h3 className="text-sm font-semibold text-fg">
        Trao đổi trong thẻ ({comments.length})
      </h3>
      <p className="mt-0.5 text-[11px] text-fg-muted">
        Dành cho thành viên trong thẻ, kĩ thuật phụ trách và Admin trao đổi.
      </p>

      <div className="scroll-dark mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1">
        {loadingDetail ? (
          <p className="text-xs text-fg-muted">Đang tải trao đổi...</p>
        ) : comments.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line p-3 text-xs text-fg-muted">
            Chưa có tin nhắn trao đổi nào.
          </p>
        ) : (
          comments.map((item) => (
            <div
              key={item._id}
              className="rounded-xl border border-line/80 bg-surface/80 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-fg">
                    {item.author?.displayName || item.author?.username || 'Người dùng'}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      ROLE_BADGE[item.authorProjectRole]
                    }`}
                  >
                    {item.authorProjectRole}
                  </span>
                </div>
                <span className="text-[10px] text-fg-muted">
                  {new Date(item.createdAt).toLocaleString('vi-VN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    day: '2-digit',
                    month: '2-digit',
                  })}
                </span>
              </div>
              <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed">
                {item.content}
              </p>
            </div>
          ))
        )}
      </div>

      {canComment ? (
        <form
          onSubmit={handleSubmitComment}
          className="mt-3 flex gap-2 border-t border-line pt-3"
        >
          <textarea
            rows={2}
            maxLength={5000}
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder="Nhập nội dung trao đổi..."
            className="field min-h-14 flex-1 resize-none py-2 text-xs"
          />
          <button
            type="submit"
            disabled={submitting || !commentText.trim()}
            className="gap-1.5 btn btn-primary self-end px-3.5 text-xs"
          >
            <IconSend className="size-4 shrink-0" aria-hidden />
            <span>Gửi</span>
          </button>
        </form>
      ) : (
        <p className="mt-3 rounded-xl bg-surface/70 p-2.5 text-[11px] text-fg-muted">
          Bạn cần được gán vào thẻ (hoặc là KT/Admin) để tham gia trao đổi.
        </p>
      )}
    </aside>
  )
}