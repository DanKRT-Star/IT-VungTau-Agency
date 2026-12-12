import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { DragDropProvider, DragOverlay } from '@dnd-kit/react'
import { Reveal } from '../components/Animation/Reveal'
import { AddProjectMemberModal } from '../components/Project/AddProjectMemberModal'
import { SegmentedTabs } from '../components/ui/SegmentedTabs'
import { BoardColumnLane, ColumnVisualContent } from '../components/Workspace/BoardColumnLane'
import { CardDetailModal } from '../components/Workspace/CardDetailModal'
import { CreateCardModal } from '../components/Workspace/CreateCardModal'
import { ProjectDeadlineModal } from '../components/Workspace/ProjectDeadlineModal'
import { ProjectStatusModal } from '../components/Workspace/ProjectStatusModal'
import { useAuthStore } from '../stores/useAuthStore'
import { useBoardStore } from '../stores/useBoardStore'
import { useCardStore } from '../stores/useCardStore'
import { useProjectStore } from '../stores/useProjectStore'
import type { BoardColumn } from '../types/board'
import type { BoardCardItem, ProjectBoardRole, ProjectMemberOption } from '../types/card'
import type { ProjectMemberItem } from '../types/project'
import { getProjectPermissions } from '../utils/projectPermissions'
import {
  MAX_BOARD_COLUMNS,
  PROJECT_STATUS_LABEL,
  PROJECT_STATUS_STYLE,
  ROLE_LABEL,
  ROLE_STYLE,
} from '../utils/workspace'
import { CardVisualContent } from '@/components/Workspace/BoardCardItem'

type WorkspaceTab = 'board' | 'members'

const NO_COLUMNS: Set<string> = new Set()

// Deadline lưu dạng ISO của 00:00 UTC ngày được chọn: lấy phần ngày, không đổi múi giờ
const formatDeadlineDate = (iso: string) => {
  const [year, month, day] = iso.slice(0, 10).split('-')
  return `${day}/${month}/${year}`
}

const resolveTargetColumnAndIndex = (
  list: BoardCardItem[],
  cardId: string,
  targetId: string,
  columnIds: Set<string>
) => {
  if (columnIds.has(targetId)) {
    const colCards = list.filter((c) => c.columnId === targetId && c._id !== cardId)
    return { targetColumnId: targetId, targetIndex: colCards.length }
  }
  const overCard = list.find((c) => c._id === targetId)
  if (!overCard) return null
  const colCards = list.filter((c) => c.columnId === overCard.columnId && c._id !== cardId)
  const idxInCol = colCards.findIndex((c) => c._id === overCard._id)
  return {
    targetColumnId: overCard.columnId,
    targetIndex: idxInCol >= 0 ? idxInCol : colCards.length,
  }
}

const applyCardPreviewMove = (
  sourceList: BoardCardItem[],
  cardId: string,
  targetId: string,
  columnIds: Set<string>,
  // Cột không được thả vào (dev không được kéo thẻ sang cột hoàn thành)
  blockedColumnIds: Set<string> = NO_COLUMNS
): BoardCardItem[] => {
  const resolved = resolveTargetColumnAndIndex(sourceList, cardId, targetId, columnIds)
  if (!resolved) return sourceList
  if (blockedColumnIds.has(resolved.targetColumnId)) return sourceList

  const movingCard = sourceList.find((c) => c._id === cardId)
  if (!movingCard) return sourceList

  const updatedMoving: BoardCardItem = { ...movingCard, columnId: resolved.targetColumnId }
  const remaining = sourceList.filter((c) => c._id !== cardId)

  const next: BoardCardItem[] = []
  for (const colId of columnIds) {
    const itemsInCol = remaining.filter((c) => c.columnId === colId)
    if (colId === resolved.targetColumnId) {
      itemsInCol.splice(resolved.targetIndex, 0, updatedMoving)
    }
    next.push(...itemsInCol)
  }
  return next
}

const reorderColumnPreview = (
  list: BoardColumn[],
  sourceColId: string,
  targetId: string,
  allCards: BoardCardItem[]
): BoardColumn[] => {
  const fromIdx = list.findIndex((c) => c._id === sourceColId)
  if (fromIdx < 0) return list

  let targetColId = targetId
  if (!list.some((c) => c._id === targetId)) {
    const cardTarget = allCards.find((c) => c._id === targetId)
    if (cardTarget) targetColId = cardTarget.columnId
  }

  const toIdx = list.findIndex((c) => c._id === targetColId)
  if (toIdx < 0 || fromIdx === toIdx) return list

  const next = [...list]
  const [moved] = next.splice(fromIdx, 1)
  next.splice(toIdx, 0, moved)
  return next
}

export function BoardDetailPage() {
  const { projectId } = useParams<{ projectId: string }>()
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('board')
  const [creatingInColumnId, setCreatingInColumnId] = useState<string | null>(null)
  const [showStatusModal, setShowStatusModal] = useState(false)
  const [showDeadlineModal, setShowDeadlineModal] = useState(false)
  const [showAddMemberModal, setShowAddMemberModal] = useState(false)
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null)

  const projects = useProjectStore((s) => s.projects)
  const fetchProjectById = useProjectStore((s) => s.fetchProjectById)
  const updateProjectStatus = useProjectStore((s) => s.updateProjectStatus)
  const updateProjectDeadline = useProjectStore((s) => s.updateProjectDeadline)
  const removeProjectMember = useProjectStore((s) => s.removeProjectMember)
  const navigate = useNavigate()

  const user = useAuthStore((s) => s.user)
  const {
    boards,
    loading,
    saving,
    error,
    fetchBoard,
    createColumn,
    updateColumn,
    reorderColumns,
    deleteColumn,
  } = useBoardStore()

  const {
    cardsByProject,
    activeCardId,
    comments,
    loadingDetail,
    submitting: cardSubmitting,
    error: cardError,
    fetchCards,
    openCardModal,
    closeCardModal,
    createCard,
    moveCard,
  } = useCardStore()

  const [draggingCardId, setDraggingCardId] = useState<string | null>(null)
  const [draftCards, setDraftCards] = useState<BoardCardItem[] | null>(null)
  // Bản sao đồng bộ của draftCards: onDragEnd luôn đọc đúng vị trí đang hiển thị lúc thả,
  // không phụ thuộc vào việc `target` lúc thả là thẻ nào hay chính thẻ đang kéo
  const draftCardsRef = useRef<BoardCardItem[] | null>(null)
  const updateDraftCards = (next: BoardCardItem[] | null) => {
    draftCardsRef.current = next
    setDraftCards(next)
  }
  const [draggingColumnId, setDraggingColumnId] = useState<string | null>(null)
  const [draftColumns, setDraftColumns] = useState<BoardColumn[] | null>(null)
  const draftColumnsRef = useRef<BoardColumn[] | null>(null)
  const updateDraftColumns = (next: BoardColumn[] | null) => {
    draftColumnsRef.current = next
    setDraftColumns(next)
  }
  const [newName, setNewName] = useState('')
  const [newIsDone, setNewIsDone] = useState(false)

  useEffect(() => {
    if (!projectId) return
    void fetchBoard(projectId)
    void fetchCards(projectId)
  }, [projectId, fetchBoard, fetchCards])

  useEffect(() => {
    if (activeTab === 'members' && projectId) {
      void fetchProjectById(projectId)
    }
  }, [activeTab, projectId, fetchProjectById])

  const board = projectId ? boards[projectId] : undefined
  const project = useMemo(
    () => projects.find((p) => p._id === projectId),
    [projects, projectId]
  )

  // Thông tin dự án và quyền của người xem đi kèm GET /board, không cần tải cả workspace
  const meta = board?.project
  const canManage = !!meta?.canManage

  const canManageMembers = useMemo(() => {
    if (project) {
      const perms = getProjectPermissions(project, user)
      return perms.isAdmin || perms.isLead
    }
    return canManage
  }, [project, user, canManage])

  const projectRole: ProjectBoardRole = useMemo(() => {
    if (user?.role === 'admin' || meta?.myRole === 'ADMIN') return 'ADMIN'
    if (meta?.myRole === 'LEAD') return 'LEAD'
    return 'MEMBER'
  }, [user?.role, meta?.myRole])

  // Admin / PM phụ trách: toàn quyền với thẻ. Thành viên (dev): tạo thẻ (tự gán cho mình)
  // và kéo thẻ của mình giữa các cột không phải cột hoàn thành. Người chỉ xem: không làm được gì.
  const isManagerRole = projectRole === 'ADMIN' || projectRole === 'LEAD'
  const isMemberRole = meta?.myRole === 'MEMBER'
  const doneColumnIds = useMemo(
    () => new Set((board?.columns ?? []).filter((col) => col.isDone).map((col) => col._id)),
    [board?.columns]
  )
  const canDragCardItem = (card: BoardCardItem) => {
    if (isManagerRole) return true
    if (!isMemberRole || !user?._id) return false
    return !doneColumnIds.has(card.columnId) && card.assignees.some((a) => a._id === user._id)
  }
  const blockedDropColumnIds = isManagerRole ? NO_COLUMNS : doneColumnIds
  const boardCards = useMemo(
    () => (projectId ? cardsByProject[projectId] || [] : []),
    [projectId, cardsByProject]
  )
  const displayedCards = draftCards ?? boardCards

  const draggingCard = useMemo(
    () => displayedCards.find((c) => c._id === draggingCardId) || null,
    [displayedCards, draggingCardId]
  )

  const activeCard = useMemo(
    () => boardCards.find((c) => c._id === activeCardId) || null,
    [boardCards, activeCardId]
  )

  const boardMembers = board?.members

  const projectMembers: ProjectMemberOption[] = useMemo(() => {
    if (boardMembers && boardMembers.length > 0) {
      return boardMembers
    }

    const map = new Map<string, ProjectMemberOption>()
    if (meta?.lead?._id) {
      map.set(meta.lead._id, {
        userId: meta.lead._id,
        displayName: meta.lead.displayName,
        username: meta.lead.username,
        projectRole: 'LEAD',
      })
    }
    for (const c of boardCards) {
      for (const u of c.assignees || []) {
        if (!map.has(u._id)) {
          map.set(u._id, {
            userId: u._id,
            displayName: u.displayName,
            username: u.username,
            projectRole: 'MEMBER',
          })
        }
      }
    }
    return Array.from(map.values())
  }, [boardMembers, meta, boardCards])

  // VIEWER chỉ xem: backend không cho gán vào thẻ / task
  const assignableMembers = useMemo(
    () => projectMembers.filter((m) => m.projectRole !== 'VIEWER'),
    [projectMembers]
  )

  const columns = useMemo(() => board?.columns ?? [], [board?.columns])
  const displayedColumns = draftColumns ?? columns
  const draggingColumn = useMemo(
    () => displayedColumns.find((col) => col._id === draggingColumnId) || null,
    [displayedColumns, draggingColumnId]
  )

  if (!board) {
    if (loading) {
      return (
        <div className="space-y-5" role="status" aria-label="Đang tải bảng công việc">
          <div className="shimmer h-24 rounded-2xl" />
          <div className="shimmer h-64 rounded-2xl" />
        </div>
      )
    }
    return (
      <div className="surface p-8 text-center">
        <p className="text-sm text-mist-300">{error || 'Không tìm thấy bảng công việc.'}</p>
        <button
          type="button"
          onClick={() => navigate('/workspace')}
          className="mt-3 text-xs font-semibold text-rev hover:underline"
        >
          ← Quay lại Workspace
        </button>
      </div>
    )
  }

  const canAddColumn = canManage && columns.length < MAX_BOARD_COLUMNS

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault()
    const name = newName.trim()
    if (!name || !projectId) return
    if (await createColumn(projectId, { name, isDone: newIsDone })) {
      setNewName('')
      setNewIsDone(false)
    }
  }

  const handleDelete = (columnId: string, name: string) => {
    if (!projectId) return
    if (!window.confirm(`Xóa cột "${name}"?`)) return
    void deleteColumn(projectId, columnId)
  }

  const handleRemoveMember = async (member: ProjectMemberItem) => {
    if (!projectId || !project) return
    const memberUser = typeof member.user === 'object' && member.user ? member.user : null
    const name = memberUser ? memberUser.displayName || memberUser.username : 'thành viên này'
    if (!window.confirm(`Xóa "${name}" khỏi dự án "${project.projectName}"?`)) return

    setRemovingMemberId(member._id)
    try {
      await removeProjectMember(projectId, member._id)
      void fetchBoard(projectId)
    } finally {
      setRemovingMemberId(null)
    }
  }

  const leadUser =
    project?.leadId && typeof project.leadId === 'object' ? project.leadId : null
  const memberItems = project?.members ?? []
  const totalMemberCount =
    project ? (leadUser ? 1 : 0) + memberItems.length : (meta?.memberCount ?? projectMembers.length)

  return (
    <div className="min-w-0 space-y-5">
      <Reveal>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate('/workspace')}
            className="inline-flex items-center text-xs font-medium text-mist-400 transition-colors hover:text-mist-100"
          >
            ← Quay lại Workspace
          </button>
          {projectId && (
            <Link to={`/projects/${projectId}`} className="btn btn-ghost">
              Thông tin dự án
            </Link>
          )}
        </div>
      </Reveal>

      <Reveal delay={40}>
        <div className="surface p-5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-lg font-semibold tracking-tight text-mist-100">
              {meta?.projectName || 'Bảng công việc'}
            </h1>
            {meta && (
              <>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${PROJECT_STATUS_STYLE[meta.projectStatus]}`}
                >
                  {PROJECT_STATUS_LABEL[meta.projectStatus]}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${ROLE_STYLE[meta.myRole]}`}
                >
                  {ROLE_LABEL[meta.myRole]}
                </span>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => setShowStatusModal(true)}
                    className="btn btn-ghost px-2.5 py-1 text-xs"
                  >
                    Đổi trạng thái
                  </button>
                )}
                {canManage && (
                  <button
                    type="button"
                    onClick={() => setShowDeadlineModal(true)}
                    className="btn btn-ghost px-2.5 py-1 text-xs"
                  >
                    Hạn bàn giao
                  </button>
                )}
              </>
            )}
          </div>
          {meta && (
            <p className="mt-1 text-sm text-mist-400">
              {meta.customerName || 'Chưa có khách hàng'}
              {' · '}
              {meta.lead ? `PM: ${meta.lead.displayName || meta.lead.username}` : 'Chưa gán PM'}
              {' · '}
              {totalMemberCount} thành viên
              {' · '}
              Hạn bàn giao: {meta.deadline ? formatDeadlineDate(meta.deadline) : 'chưa đặt'}
            </p>
          )}
        </div>
      </Reveal>

      {(error || cardError) && (
        <div role="alert" className="alert-error">
          {error || cardError}
        </div>
      )}

      <Reveal delay={60}>
        <SegmentedTabs
          ariaLabel="Chế độ xem trong Workspace"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            { value: 'board', label: `Bảng công việc (${columns.length})` },
            { value: 'members', label: `Thành viên (${totalMemberCount})` },
          ]}
        />
      </Reveal>

      {activeTab === 'board' ? (
        <>
          <Reveal delay={80}>
            <DragDropProvider
              onDragStart={(event) => {
                const source = event.operation.source
                const id = source?.id ? String(source.id) : null
                const entityType = source?.data?.entityType

                if (entityType === 'column') {
                  if (!canManage) return
                  setDraggingColumnId(id)
                  updateDraftColumns(columns)
                  return
                }

                const startCard = boardCards.find((c) => c._id === id)
                if (!startCard || !canDragCardItem(startCard)) return
                setDraggingCardId(id)
                updateDraftCards(boardCards)
              }}
              onDragOver={(event) => {
                const source = event.operation.source
                const target = event.operation.target
                const sourceId = source?.id ? String(source.id) : ''
                const targetId = target?.id ? String(target.id) : ''
                if (!sourceId || !targetId || sourceId === targetId) return

                if (source?.data?.entityType === 'column') {
                  if (!canManage) return
                  updateDraftColumns(
                    reorderColumnPreview(
                      draftColumnsRef.current ?? columns,
                      sourceId,
                      targetId,
                      displayedCards
                    )
                  )
                  return
                }

                const overSourceCard = boardCards.find((c) => c._id === sourceId)
                if (!overSourceCard || !canDragCardItem(overSourceCard)) return
                const columnIds = new Set(displayedColumns.map((col) => col._id))
                updateDraftCards(
                  applyCardPreviewMove(
                    draftCardsRef.current ?? boardCards,
                    sourceId,
                    targetId,
                    columnIds,
                    blockedDropColumnIds
                  )
                )
              }}
              onDragEnd={(event) => {
                const source = event.operation.source
                const sourceId = source?.id
                  ? String(source.id)
                  : draggingColumnId || draggingCardId || ''
                if (source?.data?.entityType === 'column' || draggingColumnId) {
                  // Thứ tự cuối cùng chính là bản xem trước đang hiển thị lúc thả
                  const finalCols = event.canceled ? null : draftColumnsRef.current

                  setDraggingColumnId(null)

                  if (!projectId || !canManage || !finalCols) {
                    updateDraftColumns(null)
                    return
                  }
                  const nextIds = finalCols.map((c) => c._id)
                  const prevIds = columns.map((c) => c._id)
                  if (!nextIds.some((id, idx) => id !== prevIds[idx])) {
                    updateDraftColumns(null)
                    return
                  }

                  // Giữ thứ tự mới đến khi server xác nhận, tránh cột nhảy về chỗ cũ rồi mới nhảy lại
                  void reorderColumns(projectId, nextIds).finally(() => updateDraftColumns(null))
                  return
                }

                // Vị trí cuối cùng chính là bản xem trước đang hiển thị
                const finalList = event.canceled || !sourceId ? null : draftCardsRef.current

                setDraggingCardId(null)

                const movedCard = finalList?.find((c) => c._id === sourceId)
                const sourceCard = boardCards.find((c) => c._id === sourceId)
                if (
                  !projectId ||
                  !sourceCard ||
                  !canDragCardItem(sourceCard) ||
                  !finalList ||
                  !movedCard
                ) {
                  updateDraftCards(null)
                  return
                }

                const targetIndex = finalList
                  .filter((c) => c.columnId === movedCard.columnId)
                  .findIndex((c) => c._id === sourceId)
                const originalCard = boardCards.find((c) => c._id === sourceId)
                const originalIndex = boardCards
                  .filter((c) => c.columnId === movedCard.columnId)
                  .findIndex((c) => c._id === sourceId)
                if (originalCard?.columnId === movedCard.columnId && originalIndex === targetIndex) {
                  updateDraftCards(null)
                  return
                }

                // Giữ thẻ ở vị trí mới cho đến khi server xác nhận, tránh nhảy về chỗ cũ rồi mới nhảy lại
                void moveCard(projectId, sourceId, {
                  targetColumnId: movedCard.columnId,
                  targetIndex: targetIndex >= 0 ? targetIndex : 0,
                }).finally(() => updateDraftCards(null))
              }}
            >
              <div className="flex items-stretch gap-4 overflow-x-auto pb-3">
                {displayedColumns.map((column, index) => (
                  <BoardColumnLane
                    key={column._id}
                    column={column}
                    cards={displayedCards.filter((c) => c.columnId === column._id)}
                    index={index}
                    canManage={canManage}
                    canCreateCard={isManagerRole || (isMemberRole && !column.isDone)}
                    canDragCard={canDragCardItem}
                    saving={saving || cardSubmitting}
                    onRename={(name) =>
                      projectId
                        ? updateColumn(projectId, column._id, { name })
                        : Promise.resolve(false)
                    }
                    onToggleDone={() =>
                      projectId &&
                      void updateColumn(projectId, column._id, { isDone: !column.isDone })
                    }
                    onDelete={() => handleDelete(column._id, column.name)}
                    onOpenCreateCard={(colId) => setCreatingInColumnId(colId)}
                    onOpenCard={(cardId) => projectId && void openCardModal(projectId, cardId)}
                  />
                ))}

                {canAddColumn && (
                  <form
                    onSubmit={handleAdd}
                    className="surface flex w-72 shrink-0 flex-col gap-3 self-start p-3"
                    aria-label="Thêm cột mới"
                  >
                    <h3 className="text-sm font-semibold text-mist-100">Thêm cột</h3>
                    <input
                      value={newName}
                      maxLength={50}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Tên cột"
                      className="field h-10"
                      aria-label="Tên cột mới"
                    />
                    <label className="flex items-center gap-2 text-xs text-mist-300">
                      <input
                        type="checkbox"
                        checked={newIsDone}
                        onChange={(e) => setNewIsDone(e.target.checked)}
                      />
                      Cột hoàn thành
                    </label>
                    <button
                      type="submit"
                      disabled={saving || !newName.trim()}
                      className="btn btn-primary"
                    >
                      {saving ? 'Đang thêm...' : '+ Thêm cột'}
                    </button>
                    <p className="text-xs text-mist-400">
                      {columns.length}/{MAX_BOARD_COLUMNS} cột
                    </p>
                  </form>
                )}
              </div>

              <DragOverlay>
                {draggingCard && (
                  <div className="w-80 rotate-2 scale-[1.02] cursor-grabbing rounded-xl border border-rev bg-ink-800 p-3 opacity-85 shadow-2xl transition-transform">
                    <CardVisualContent card={draggingCard} />
                  </div>
                )}
                {draggingColumn && (
                  <div className="surface flex w-80 rotate-2 scale-[1.02] cursor-grabbing flex-col gap-3 rounded-2xl border border-rev p-3 opacity-85 shadow-2xl transition-transform">
                    <ColumnVisualContent
                      column={draggingColumn}
                      cards={displayedCards.filter((c) => c.columnId === draggingColumn._id)}
                      canManage={false}
                      canCreateCard={false}
                      canDragCard={() => false}
                      saving={false}
                      onRename={() => Promise.resolve(false)}
                      onToggleDone={() => {}}
                      onDelete={() => {}}
                      onOpenCreateCard={() => {}}
                      onOpenCard={() => {}}
                    />
                  </div>
                )}
              </DragOverlay>
            </DragDropProvider>
          </Reveal>

          {!canManage && meta && (
            <p className="text-xs text-mist-400">
              Chỉ quản trị viên hoặc PM phụ trách mới chỉnh sửa được các cột của bảng.
            </p>
          )}
        </>
      ) : (
        <Reveal delay={80}>
          <section
            aria-label="Danh sách thành viên workspace"
            className="surface space-y-4 p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-mist-100">
                  Danh sách thành viên dự án
                </h2>
                <p className="text-xs text-mist-400">
                  Quản lý thành viên tham gia dự án và bảng công việc.
                </p>
              </div>
              {canManageMembers && project && (
                <button
                  type="button"
                  onClick={() => setShowAddMemberModal(true)}
                  className="btn btn-soft px-3.5 py-1.5 text-xs"
                >
                  + Thêm thành viên
                </button>
              )}
            </div>

            {project ? (
              !leadUser && memberItems.length === 0 ? (
                <p className="py-6 text-center text-sm text-mist-400">
                  Dự án chưa có Project Manager hay thành viên nào.
                </p>
              ) : (
                <div className="divide-y divide-white/5 rounded-xl border border-white/10">
                  {leadUser && (
                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rev/15 text-xs font-semibold text-rev">
                          {(leadUser.displayName || leadUser.username).slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-mist-100">
                            {leadUser.displayName || leadUser.username}
                          </p>
                          <p className="truncate text-xs text-mist-400">
                            @{leadUser.username}
                            {leadUser.email ? ` · ${leadUser.email}` : ''}
                          </p>
                        </div>
                      </div>
                      <span className="inline-flex items-center rounded-full border border-rev/40 bg-rev/15 px-2.5 py-1 text-xs font-medium text-rev">
                        Project Manager
                      </span>
                    </div>
                  )}

                  {memberItems.map((m) => {
                    const memberUser = typeof m.user === 'object' && m.user ? m.user : null
                    const name = memberUser
                      ? memberUser.displayName || memberUser.username
                      : 'Tài khoản không còn tồn tại'
                    const username = memberUser?.username ? `@${memberUser.username}` : '-'
                    const isBusy = removingMemberId === m._id

                    return (
                      <div
                        key={m._id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink-700 text-xs font-semibold text-mist-200">
                            {name.slice(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-mist-100">{name}</p>
                            <p className="truncate text-xs text-mist-400">
                              {username}
                              {memberUser?.email ? ` · ${memberUser.email}` : ''}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5">
                          <span className="rounded-full border border-white/10 bg-ink-800 px-2.5 py-1 text-xs font-medium text-mist-200">
                            {m.role === 'VIEWER' ? 'Chỉ xem' : 'Thành viên'}
                          </span>
                          {canManageMembers && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRemoveMember(m)}
                              className="btn btn-danger px-2.5 py-1 text-xs"
                            >
                              {isBusy ? 'Đang xóa...' : 'Xóa'}
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )
            ) : projectMembers.length === 0 ? (
              <p className="py-6 text-center text-sm text-mist-400">
                Đang tải danh sách thành viên...
              </p>
            ) : (
              <div className="divide-y divide-white/5 rounded-xl border border-white/10">
                {projectMembers.map((member) => {
                  const displayName = member.displayName || member.username
                  const roleLabel =
                    member.projectRole === 'LEAD'
                      ? 'Project Manager'
                      : member.projectRole === 'VIEWER'
                        ? 'Chỉ xem'
                        : 'Thành viên'

                  return (
                    <div
                      key={member.userId}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rev/15 text-xs font-semibold text-rev">
                          {displayName.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-mist-100">
                            {displayName}
                          </p>
                          <p className="truncate text-xs text-mist-400">@{member.username}</p>
                        </div>
                      </div>
                      <span className="rounded-full border border-white/10 bg-ink-800 px-2.5 py-1 text-xs font-medium text-mist-200">
                        {roleLabel}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </Reveal>
      )}

      {showAddMemberModal && project && (
        <AddProjectMemberModal
          project={project}
          onClose={() => {
            setShowAddMemberModal(false)
            if (projectId) void fetchBoard(projectId)
          }}
        />
      )}

      {projectId && meta && showStatusModal && (
        <ProjectStatusModal
          projectName={meta.projectName}
          currentStatus={meta.projectStatus}
          isAdmin={user?.role === 'admin'}
          onSubmit={(status, reason) => updateProjectStatus(projectId, { status, reason })}
          onClose={() => setShowStatusModal(false)}
        />
      )}

      {projectId && meta && showDeadlineModal && (
        <ProjectDeadlineModal
          projectName={meta.projectName}
          currentDeadline={meta.deadline}
          onSubmit={(deadline) => updateProjectDeadline(projectId, deadline)}
          onClose={() => setShowDeadlineModal(false)}
        />
      )}

      {projectId && creatingInColumnId && (
        <CreateCardModal
          columns={isManagerRole ? columns : columns.filter((col) => !col.isDone)}
          canAssign={isManagerRole}
          defaultColumnId={creatingInColumnId}
          projectMembers={assignableMembers}
          submitting={cardSubmitting}
          onCreate={(payload) => createCard(projectId, payload)}
          onClose={() => setCreatingInColumnId(null)}
        />
      )}

      {projectId && activeCard && (
        <CardDetailModal
          key={activeCard._id}
          projectId={projectId}
          card={activeCard}
          comments={comments}
          loadingDetail={loadingDetail}
          submitting={cardSubmitting}
          currentUserId={user?._id}
          projectRole={projectRole}
          projectMembers={assignableMembers}
          onClose={closeCardModal}
        />
      )}
    </div>
  )
}