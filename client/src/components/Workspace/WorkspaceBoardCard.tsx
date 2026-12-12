import { Link } from 'react-router-dom'
import {
  PROJECT_STATUS_LABEL,
  PROJECT_STATUS_STYLE,
  ROLE_LABEL,
  ROLE_STYLE,
  idx,
} from '../../utils/workspace'
import type { WorkspaceBoard } from '../../types/workspace'

const MAX_VISIBLE_COLUMNS = 4

export function WorkspaceBoardCard({ board, index }: { board: WorkspaceBoard; index: number }) {
  const visibleColumns = board.columns.slice(0, MAX_VISIBLE_COLUMNS)
  const hiddenCount = board.columns.length - visibleColumns.length

  return (
    <Link
      to={`/workspace/${board.projectId}`}
      style={idx(index)}
      className="row-in surface group flex min-w-0 flex-col gap-3 p-4 transition-colors hover:border-rev"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold text-mist-100 hover:text-rev hover:underline">
            {board.projectName}
          </h3>
          <p className="truncate text-xs text-mist-400">
            {board.customerName || 'Chưa có khách hàng'}
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${ROLE_STYLE[board.myRole]}`}
        >
          {ROLE_LABEL[board.myRole]}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${PROJECT_STATUS_STYLE[board.projectStatus]}`}
        >
          {PROJECT_STATUS_LABEL[board.projectStatus]}
        </span>
      </div>

      {/* Các cột của bảng */}
      <div className="flex flex-wrap items-center gap-1.5">
        {visibleColumns.map((column) => (
          <span
            key={column._id}
            className="rounded-full border border-ink-600 bg-ink-700 px-2.5 py-0.5 text-xs text-mist-100"
          >
            {column.name}
            {column.isDone && <span className="ml-1 text-emerald-300">✓</span>}
          </span>
        ))}
        {hiddenCount > 0 && <span className="text-xs text-mist-400">+{hiddenCount} cột</span>}
        {board.columns.length === 0 && <span className="text-xs text-mist-400">Chưa có cột</span>}
      </div>

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-ink-700 pt-3 text-xs text-mist-400">
        <span className="min-w-0 truncate">
          {board.lead ? `PM: ${board.lead.displayName || board.lead.username}` : 'Chưa gán PM'}
          {' · '}
          {board.memberCount} thành viên
        </span>
        <span className="shrink-0 font-medium text-rev group-hover:underline">Mở bảng →</span>
      </div>
    </Link>
  )
}