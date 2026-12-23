import { Link, useNavigate } from 'react-router-dom'
import {
  PROJECT_STATUS_LABEL,
  PROJECT_STATUS_STYLE,
  ROLE_LABEL,
  ROLE_STYLE,
  idx,
} from '../../utils/workspace'
import { SelectionCheckbox } from '../ui/BulkActionBar'
import type { WorkspaceBoard } from '../../types/workspace'

const MAX_VISIBLE_COLUMNS = 4

export function WorkspaceBoardCard({
  board,
  index,
  selectionEnabled = false,
  selected = false,
  disabled = false,
  onToggleSelect,
}: {
  board: WorkspaceBoard
  index: number
  selectionEnabled?: boolean
  selected?: boolean
  disabled?: boolean
  onToggleSelect?: () => void
}) {
  const navigate = useNavigate()
  const visibleColumns = board.columns.slice(0, MAX_VISIBLE_COLUMNS)
  const hiddenCount = board.columns.length - visibleColumns.length

  return (
    <div
      style={idx(index)}
      onClick={() => navigate(`/workspace/${board._id}`)}
      className={`row-in surface group flex min-w-0 cursor-pointer flex-col gap-3 p-4 transition-colors hover:border-success ${
        selected ? 'border-success bg-success/5' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          {selectionEnabled && board.canManage && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="mt-0.5 shrink-0"
            >
              <SelectionCheckbox
                checked={selected}
                disabled={disabled}
                onChange={onToggleSelect}
                aria-label={`Chọn workspace ${board.name}`}
              />
            </div>
          )}
          <div className="min-w-0">
            <Link
              to={`/workspace/${board._id}`}
              onClick={(e) => e.stopPropagation()}
              className="block truncate text-base font-semibold text-fg hover:text-success hover:underline"
            >
              {board.name}
            </Link>
            {board.project ? (
              <p className="truncate text-xs text-fg-muted">
                Dự án: {board.project.projectName}
                {board.project.customerName ? ` · ${board.project.customerName}` : ''}
              </p>
            ) : (
              <p className="truncate text-xs text-fg-muted">
                {board.description || 'Workspace độc lập'}
              </p>
            )}
          </div>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${ROLE_STYLE[board.myRole]}`}
        >
          {ROLE_LABEL[board.myRole]}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {board.project ? (
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${PROJECT_STATUS_STYLE[board.project.status]}`}
          >
            {PROJECT_STATUS_LABEL[board.project.status]}
          </span>
        ) : (
          <span className="rounded-full border border-line-strong bg-surface px-2.5 py-0.5 text-xs font-medium text-fg-soft">
            Độc lập
          </span>
        )}
      </div>

      {/* Các cột của bảng */}
      <div className="flex flex-wrap items-center gap-1.5">
        {visibleColumns.map((column) => (
          <span
            key={column._id}
            className="rounded-full border border-line-strong bg-hover px-2.5 py-0.5 text-xs text-fg"
          >
            {column.name}
            {column.isDone && <span className="ml-1 text-success">✓</span>}
          </span>
        ))}
        {hiddenCount > 0 && <span className="text-xs text-fg-muted">+{hiddenCount} cột</span>}
        {board.columns.length === 0 && <span className="text-xs text-fg-muted">Chưa có cột</span>}
      </div>

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-3 text-xs text-fg-muted">
        <span className="min-w-0 truncate">
          {board.lead ? `Lead: ${board.lead.displayName || board.lead.username}` : 'Chưa gán Lead'}
          {' · '}
          {board.memberCount} thành viên
        </span>
        <Link
          to={`/workspace/${board._id}`}
          onClick={(e) => e.stopPropagation()}
          className="shrink-0 font-medium text-success group-hover:underline"
        >
          Mở bảng →
        </Link>
      </div>
    </div>
  )
}
