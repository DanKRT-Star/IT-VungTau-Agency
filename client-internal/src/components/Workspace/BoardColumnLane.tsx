import { Plus as IconPlus, Save as IconSave, Trash2 as IconTrash2, X as IconX } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { CollisionPriority } from '@dnd-kit/abstract'
import { useSortable } from '@dnd-kit/react/sortable'
import type { BoardColumn } from '../../types/board'
import type { BoardCardItem as BoardCardData } from '../../types/card'
import { BoardCardItem } from './BoardCardItem'

interface Props {
  column: BoardColumn
  cards: BoardCardData[]
  index: number
  canManage: boolean
  // Được tạo thẻ trong cột này (dev không được tạo ở cột hoàn thành)
  canCreateCard: boolean
  // Quyền kéo tính theo từng thẻ (dev chỉ kéo thẻ của mình, không kéo thẻ đã hoàn thành)
  canDragCard: (card: BoardCardData) => boolean
  saving: boolean
  onRename: (name: string) => Promise<boolean>
  onToggleDone: () => void
  onDelete: () => void
  onOpenCreateCard: (columnId: string) => void
  onOpenCard: (cardId: string) => void
}

export function ColumnVisualContent({
  column,
  cards,
  canManage,
  canCreateCard,
  canDragCard,
  saving,
  onRename,
  onToggleDone,
  onDelete,
  onOpenCreateCard,
  onOpenCard,
  dragHandleRef,
}: Omit<Props, 'index'> & {
  dragHandleRef?: (element: Element | null) => void
}) {
  const [isRenaming, setIsRenaming] = useState(false)
  const [name, setName] = useState(column.name)

  const startRename = () => {
    setName(column.name)
    setIsRenaming(true)
  }

  const submitRename = async (e: FormEvent) => {
    e.preventDefault()
    const next = name.trim()
    if (!next || next === column.name) {
      setIsRenaming(false)
      return
    }
    if (await onRename(next)) setIsRenaming(false)
  }

  return (
    <>
      <header className="space-y-2">
        {isRenaming ? (
          <form onSubmit={submitRename} className="flex gap-2">
            <input
              autoFocus
              value={name}
              maxLength={50}
              onChange={(e) => setName(e.target.value)}
              className="field h-9 min-w-0 flex-1"
              aria-label="Tên cột"
            />
            <button type="submit" disabled={saving} className="gap-1.5 btn btn-primary px-3">
              <IconSave className="size-4 shrink-0" aria-hidden />
              <span>Lưu</span>
            </button>
            <button type="button" onClick={() => setIsRenaming(false)} className="gap-1.5 btn btn-ghost px-3">
              <IconX className="size-4 shrink-0" aria-hidden />
              <span>Hủy</span>
            </button>
          </form>
        ) : (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div
                ref={dragHandleRef}
                className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg py-0.5 ${
                  canManage ? 'cursor-grab active:cursor-grabbing' : ''
                }`}
              >
                <span className="text-xs text-fg-muted select-none" aria-hidden="true">
                  ⋮⋮
                </span>
                <h3 className="truncate text-sm font-semibold text-fg">{column.name}</h3>
                <span className="shrink-0 rounded-full bg-hover px-2 py-0.5 text-xs text-fg-soft">
                  {cards.length}
                </span>
              </div>

              {column.isDone && (
                <span className="shrink-0 rounded-full bg-success/15 px-2.5 py-0.5 text-xs font-semibold text-success">
                  Hoàn thành
                </span>
              )}
            </div>
          </div>
        )}

        {canManage && !isRenaming && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-fg-soft">
              <input type="checkbox" checked={column.isDone} disabled={saving} onChange={onToggleDone} />
              Cột hoàn thành
            </label>
            <div
              className="flex shrink-0 items-center gap-1 text-xs"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button type="button" onClick={startRename} className="btn btn-ghost px-2 py-1">
                Đổi tên
              </button>
              <button
                type="button"
                onClick={onDelete}
                disabled={saving}
                className="gap-1.5 btn btn-danger px-2 py-1"
              >
                <IconTrash2 className="size-3.5 shrink-0" aria-hidden />
                <span>Xóa</span>
              </button>
            </div>
          </div>
        )}
      </header>

      <div className="flex min-h-64 flex-1 flex-col gap-2.5">
        {cards.length === 0 ? (
          <div className="flex min-h-64 flex-1 items-center justify-center rounded-xl border border-dashed border-line-strong text-xs text-fg-muted">
            Chưa có thẻ
          </div>
        ) : (
          cards.map((card, cardIndex) => (
            <BoardCardItem
              key={card._id}
              card={card}
              index={cardIndex}
              columnId={column._id}
              canDragCard={canDragCard(card)}
              onOpen={onOpenCard}
            />
          ))
        )}
      </div>

      {canCreateCard && (
        <div className="pt-1">
          <button
            type="button"
            onClick={() => onOpenCreateCard(column._id)}
            className="gap-1.5 btn btn-soft w-full text-xs"
          >
            <IconPlus className="size-4 shrink-0" aria-hidden />
            <span>Thêm thẻ</span>
          </button>
        </div>
      )}
    </>
  )
}

export function BoardColumnLane(props: Props) {
  const { column, index, canManage } = props

  const { ref, handleRef, isDragging, isDropTarget } = useSortable({
    id: column._id,
    index,
    type: 'column',
    accept: ['column', 'card'],
    collisionPriority: CollisionPriority.Low,
    // Dev không kéo (sắp xếp) cột được, nhưng cột vẫn phải nhận thẻ thả vào
    disabled: canManage ? false : { draggable: true, droppable: false },
    data: { entityType: 'column', columnId: column._id },
  })

  return (
    <section
      ref={ref}
      aria-label={`Cột ${column.name}`}
      className={`flex w-80 shrink-0 flex-col gap-3 rounded-2xl p-3 transition-transform duration-150 ${
        isDragging
          ? 'min-h-64 border border-dashed border-success/60 bg-subtle/40 shadow-none'
          : `surface ${isDropTarget ? 'ring-2 ring-success/70' : ''}`
      }`}
    >
      {!isDragging && <ColumnVisualContent {...props} dragHandleRef={handleRef} />}
    </section>
  )
}