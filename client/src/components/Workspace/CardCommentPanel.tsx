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
  ADMIN: 'bg-violet-500/15 text-violet-300',
  LEAD: 'bg-sky-500/15 text-sky-300',
  MEMBER: 'bg-emerald-500/15 text-emerald-300',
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
    <aside className="flex max-h-[72vh] flex-col rounded-xl border border-ink-700 bg-ink-900/50 p-4 lg:sticky lg:top-0 lg:self-start lg:col-span-5">
      <h3 className="text-sm font-semibold text-mist-100">
        Trao đổi trong thẻ ({comments.length})
      </h3>
      <p className="mt-0.5 text-[11px] text-mist-400">
        Dành cho thành viên trong thẻ, PM và Admin trao đổi.
      </p>

      <div className="scroll-dark mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1">
        {loadingDetail ? (
          <p className="text-xs text-mist-400">Đang tải trao đổi...</p>
        ) : comments.length === 0 ? (
          <p className="rounded-xl border border-dashed border-ink-700 p-3 text-xs text-mist-400">
            Chưa có tin nhắn trao đổi nào.
          </p>
        ) : (
          comments.map((item) => (
            <div
              key={item._id}
              className="rounded-xl border border-ink-700/80 bg-ink-800/80 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-mist-100">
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
                <span className="text-[10px] text-mist-400">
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
          className="mt-3 flex gap-2 border-t border-ink-700 pt-3"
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
            className="btn btn-primary self-end px-3.5 text-xs"
          >
            Gửi
          </button>
        </form>
      ) : (
        <p className="mt-3 rounded-xl bg-ink-800/70 p-2.5 text-[11px] text-mist-400">
          Bạn cần được gán vào thẻ (hoặc là PM/Admin) để tham gia trao đổi.
        </p>
      )}
    </aside>
  )
}