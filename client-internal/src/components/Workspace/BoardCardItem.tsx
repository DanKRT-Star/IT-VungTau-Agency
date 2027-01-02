import { useSortable } from '@dnd-kit/react/sortable'
import type { BoardCardItem } from '../../types/card'
import { Badge } from '../ui/Badge'

interface Props {
  card: BoardCardItem
  index: number
  columnId: string
  canDragCard: boolean
  onOpen: (cardId: string) => void
}

const formatShortDate = (iso: string | null) => {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })
}

export function CardVisualContent({ card }: { card: BoardCardItem }) {
  const { total, completed, percentage } = card.progress
  const deadlineLabel = formatShortDate(card.deadline)

  return (
    <>
      <p className="line-clamp-2 text-sm font-medium text-fg group-hover:text-success">
        {card.title}
      </p>

      <div className="mt-2.5 space-y-1">
        <div className="flex items-center justify-between text-[11px] text-fg-muted">
          <span>
            Task: {completed}/{total}
          </span>
          <span className="font-semibold text-fg-soft">{percentage}%</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-hover">
          <div
            className="h-full rounded-full bg-success transition-all duration-200"
            style={{ width: `${percentage}%` }}
          />
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-muted">
        <div className="flex items-center gap-2">
          {deadlineLabel && (
            <Badge tone="warning" rounded="sm" size="sm">
              Hạn {deadlineLabel}
            </Badge>
          )}
          <span>{card.assignees.length} thành viên</span>
        </div>
        <span>{card.commentCount ?? 0} bình luận</span>
      </div>
    </>
  )
}

export function BoardCardItem({ card, index, columnId, canDragCard, onOpen }: Props) {
  const { ref, isDragging } = useSortable({
    id: card._id,
    index,
    type: 'card',
    accept: ['card'],
    group: columnId,
    // Thẻ không kéo được vẫn phải là điểm thả để thẻ khác chèn vào cột này
    disabled: canDragCard ? false : { draggable: true, droppable: false },
    data: { entityType: 'card', cardId: card._id, columnId },
  })

  return (
    <div
      ref={ref}
      role="button"
      tabIndex={0}
      onClick={() => {
        if (!isDragging) onOpen(card._id)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpen(card._id)
        }
      }}
      className={`group rounded-xl p-3 text-left transition-transform duration-150 ${
        isDragging
          ? 'min-h-24 border border-dashed border-success/60 bg-subtle/40 shadow-none'
          : 'border border-line-strong/80 bg-surface hover:border-success/60'
      } ${canDragCard ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
    >
      {!isDragging && <CardVisualContent card={card} />}
    </div>
  )
}