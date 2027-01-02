import { Plus as IconPlus, Trash2 as IconTrash2, Wifi } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { DragDropProvider, DragOverlay } from '@dnd-kit/react'
import { useWorkspaceRealtime } from '../hooks/useWorkspaceRealtime'
import { Reveal } from '../components/Animation/Reveal'
import { SegmentedTabs } from '../components/ui/SegmentedTabs'
import { FormModal } from '../components/ui/FormModal'
import { AddWorkspaceMemberModal } from '../components/Workspace/AddWorkspaceMemberModal'
import { BoardColumnLane, ColumnVisualContent } from '../components/Workspace/BoardColumnLane'
import { CardVisualContent } from '../components/Workspace/BoardCardItem'
import { CardDetailModal } from '../components/Workspace/CardDetailModal'
import { CreateCardModal } from '../components/Workspace/CreateCardModal'
import { ProjectDeadlineModal } from '../components/Workspace/ProjectDeadlineModal'
import { ProjectStatusModal } from '../components/Workspace/ProjectStatusModal'
import { WorkspaceSettingsModal } from '../components/Workspace/WorkspaceSettingsModal'
import { useAuthStore } from '../stores/useAuthStore'
import { useBoardStore } from '../stores/useBoardStore'
import { useCardStore } from '../stores/useCardStore'
import { useProjectStore } from '../stores/useProjectStore'
import { useWorkspaceStore } from '../stores/useWorkspaceStore'
import type { BoardColumn } from '../types/board'
import type { BoardCardItem, ProjectBoardRole, ProjectMemberOption } from '../types/card'
import type { WorkspaceMemberItem, WorkspaceMemberRole } from '../types/workspace'
import {
  isCompletedInPastVnMonth,
  MAX_BOARD_COLUMNS,
  PROJECT_STATUS_LABEL,
  PROJECT_STATUS_STYLE,
  ROLE_LABEL,
  ROLE_STYLE,
} from '../utils/workspace'
import { hasPermission, PERM } from '../utils/permissions'

type WorkspaceTab = 'board' | 'members'

const NO_COLUMNS: Set<string> = new Set()

const MEMBER_ROLE_LABEL: Record<WorkspaceMemberRole, string> = {
  LEAD: 'Phụ trách (KT)',
  MEMBER: 'Thành viên',
  VIEWER: 'Chỉ xem',
}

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
  const { workspaceId } = useParams<{ workspaceId: string }>()
  return <BoardDetailContent key={workspaceId ?? ''} workspaceId={workspaceId} />
}

function BoardDetailContent({ workspaceId }: { workspaceId: string | undefined }) {
  const navigate = useNavigate()

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('board')
  const [creatingInColumnId, setCreatingInColumnId] = useState<string | null>(null)
  const [showStatusModal, setShowStatusModal] = useState(false)
  const [showDeadlineModal, setShowDeadlineModal] = useState(false)
  const [showSettingsModal, setShowSettingsModal] = useState(false)
  const [showAddMemberModal, setShowAddMemberModal] = useState(false)
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null)

  const user = useAuthStore((s) => s.user)
  const updateProjectStatus = useProjectStore((s) => s.updateProjectStatus)
  const updateProjectDeadline = useProjectStore((s) => s.updateProjectDeadline)

  const {
    membersByWorkspace,
    loadingMembers,
    saving: workspaceSaving,
    fetchMembers,
    updateMemberRole,
    removeMember,
  } = useWorkspaceStore()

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
    cardsByWorkspace,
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
  const draftCardsRef = useRef<BoardCardItem[] | null>(null)
  const cardDragTokenRef = useRef(0)
  const updateDraftCards = (next: BoardCardItem[] | null) => {
    draftCardsRef.current = next
    setDraftCards(next)
  }

  const [draggingColumnId, setDraggingColumnId] = useState<string | null>(null)
  const [draftColumns, setDraftColumns] = useState<BoardColumn[] | null>(null)
  const draftColumnsRef = useRef<BoardColumn[] | null>(null)
  const columnDragTokenRef = useRef(0)
  const [lockedMoveTarget, setLockedMoveTarget] = useState<{
    cardId: string
    cardTitle: string
    targetColumnId: string
    targetIndex: number
  } | null>(null)
  const [lockedMoveReason, setLockedMoveReason] = useState('')
  const [lockedMoveError, setLockedMoveError] = useState<string | null>(null)
  const updateDraftColumns = (next: BoardColumn[] | null) => {
    draftColumnsRef.current = next
    setDraftColumns(next)
  }

  const [newName, setNewName] = useState('')
  const [newIsDone, setNewIsDone] = useState(false)

  useEffect(() => {
    if (!workspaceId) return
    void fetchBoard(workspaceId)
    void fetchCards(workspaceId)
  }, [workspaceId, fetchBoard, fetchCards])

  useEffect(() => () => closeCardModal(), [closeCardModal])

  const { connected: realtimeConnected } = useWorkspaceRealtime(workspaceId, {
    onRemovedOrArchived: () => navigate('/workspace'),
  })

  useEffect(() => {
    if (activeTab === 'members' && workspaceId) {
      void fetchMembers(workspaceId)
    }
  }, [activeTab, workspaceId, fetchMembers])

  const board = workspaceId ? boards[workspaceId] : undefined
  const meta = board?.workspace
  const linkedProject = meta?.project ?? null
  const canManage = !!meta?.canManage
  // Trang chi tiết dự án chỉ mở được với người xem mọi dự án hoặc Lead của dự án
  const canOpenProjectPage =
    hasPermission(user, PERM.projectView) &&
    (hasPermission(user, PERM.projectViewAll) || meta?.myRole === 'LEAD')

  // Dự án liên kết đã hoàn thành / hủy -> bảng công việc ở chế độ chỉ xem (bình luận vẫn mở)
  const isBoardLocked =
    !!linkedProject && ['COMPLETED', 'CANCELLED'].includes(linkedProject.status)
  const canEditBoard = canManage && !isBoardLocked

  const projectRole: ProjectBoardRole = useMemo(() => {
    if (hasPermission(user, PERM.workspaceAccessAll) || meta?.myRole === 'ADMIN') return 'ADMIN'
    if (meta?.myRole === 'LEAD') return 'LEAD'
    return 'MEMBER'
  }, [user, meta?.myRole])

  const isManagerRole = projectRole === 'ADMIN' || projectRole === 'LEAD'
  const isMemberRole = meta?.myRole === 'MEMBER'
  const isViewer = meta?.myRole === 'VIEWER'

  const doneColumnIds = useMemo(
    () => new Set((board?.columns ?? []).filter((col) => col.isDone).map((col) => col._id)),
    [board?.columns]
  )
  const canDragCardItem = (card: BoardCardItem) => {
    if (isBoardLocked || isViewer) return false
    if (projectRole === 'ADMIN') return true
    if (isManagerRole) {
      return !(doneColumnIds.has(card.columnId) && isCompletedInPastVnMonth(card.completedAt))
    }
    if (!isMemberRole || !user?._id) return false
    return !doneColumnIds.has(card.columnId) && card.assignees.some((a) => a._id === user._id)
  }
  const blockedDropColumnIds = isManagerRole ? NO_COLUMNS : doneColumnIds

  const boardCards = useMemo(
    () => (workspaceId ? cardsByWorkspace[workspaceId] || [] : []),
    [workspaceId, cardsByWorkspace]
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

  const workspaceMembers: ProjectMemberOption[] = useMemo(() => {
    if (boardMembers && boardMembers.length > 0) {
      return boardMembers.map((m) => ({
        userId: m.userId,
        displayName: m.displayName,
        username: m.username,
        role: m.role,
      }))
    }

    const map = new Map<string, ProjectMemberOption>()
    if (meta?.lead?._id) {
      map.set(meta.lead._id, {
        userId: meta.lead._id,
        displayName: meta.lead.displayName,
        username: meta.lead.username,
        role: 'LEAD',
      })
    }
    for (const c of boardCards) {
      for (const u of c.assignees || []) {
        if (!map.has(u._id)) {
          map.set(u._id, {
            userId: u._id,
            displayName: u.displayName,
            username: u.username,
            role: 'MEMBER',
          })
        }
      }
    }
    return Array.from(map.values())
  }, [boardMembers, meta, boardCards])

  // VIEWER chỉ xem: backend không cho gán vào thẻ / task
  const assignableMembers = useMemo(
    () => workspaceMembers.filter((m) => m.role !== 'VIEWER'),
    [workspaceMembers]
  )

  const detailedMembers: WorkspaceMemberItem[] = useMemo(
    () => (workspaceId ? membersByWorkspace[workspaceId] || [] : []),
    [workspaceId, membersByWorkspace]
  )

  const existingMemberUserIds = useMemo(() => {
    const ids = new Set<string>()
    for (const m of workspaceMembers) ids.add(m.userId)
    for (const m of detailedMembers) {
      const uid = typeof m.user === 'object' && m.user ? m.user._id : m.user
      if (uid) ids.add(String(uid))
    }
    return Array.from(ids)
  }, [workspaceMembers, detailedMembers])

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
        <p className="text-sm text-fg-soft">{error || 'Không tìm thấy workspace.'}</p>
        <button
          type="button"
          onClick={() => navigate('/workspace')}
          className="mt-3 text-xs font-semibold text-success hover:underline"
        >
          ← Quay lại Workspace
        </button>
      </div>
    )
  }

  const canAddColumn = canEditBoard && columns.length < MAX_BOARD_COLUMNS
  const totalMemberCount =
    detailedMembers.length > 0
      ? detailedMembers.length
      : (meta?.memberCount ?? workspaceMembers.length)

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault()
    const name = newName.trim()
    if (!name || !workspaceId || !canEditBoard) return
    if (await createColumn(workspaceId, { name, isDone: newIsDone })) {
      setNewName('')
      setNewIsDone(false)
    }
  }

  const handleDelete = (columnId: string, name: string) => {
    if (!workspaceId || !canEditBoard) return
    if (!window.confirm(`Xóa cột "${name}"?`)) return
    void deleteColumn(workspaceId, columnId)
  }

  const handleChangeMemberRole = async (
    member: WorkspaceMemberItem,
    nextRole: WorkspaceMemberRole
  ) => {
    if (!workspaceId || member.role === nextRole) return
    setBusyMemberId(member._id)
    try {
      const ok = await updateMemberRole(workspaceId, member._id, nextRole)
      if (ok) void fetchBoard(workspaceId)
    } finally {
      setBusyMemberId(null)
    }
  }

  const handleRemoveMember = async (member: WorkspaceMemberItem) => {
    if (!workspaceId || !meta) return
    const memberUser = typeof member.user === 'object' && member.user ? member.user : null
    const name = memberUser ? memberUser.displayName || memberUser.username : 'thành viên này'
    if (!window.confirm(`Xóa "${name}" khỏi workspace "${meta.name}"?`)) return

    setBusyMemberId(member._id)
    try {
      const ok = await removeMember(workspaceId, member._id)
      if (ok) {
        void fetchBoard(workspaceId)
        void fetchCards(workspaceId)
      }
    } finally {
      setBusyMemberId(null)
    }
  }

  return (
    <div className="min-w-0 space-y-5">
      <Reveal>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate('/workspace')}
            className="inline-flex items-center text-xs font-medium text-fg-muted transition-colors hover:text-fg"
          >
            ← Quay lại Workspace
          </button>
          <div className="flex flex-wrap items-center gap-2">
            {linkedProject && canOpenProjectPage && (
              <Link to={`/projects/${linkedProject._id}`} className="btn btn-ghost">
                Thông tin dự án
              </Link>
            )}
            {canManage && meta && (
              <button
                type="button"
                onClick={() => setShowSettingsModal(true)}
                className="btn btn-soft px-3 py-1.5 text-xs"
              >
                Cài đặt workspace
              </button>
            )}
          </div>
        </div>
      </Reveal>

      <Reveal delay={40}>
        <div className="surface p-5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-lg font-semibold tracking-tight text-fg">
              {meta?.name || 'Bảng công việc'}
            </h1>
            {meta && (
              <>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${ROLE_STYLE[meta.myRole]}`}
                >
                  {ROLE_LABEL[meta.myRole]}
                </span>
                {realtimeConnected && (
                  <span
                    className="inline-flex items-center gap-1 rounded-full border border-success/30 bg-success/10 px-2 py-0.5 text-[11px] font-medium text-success"
                    title="Mọi thay đổi trong workspace tự động đồng bộ realtime"
                  >
                    <Wifi className="size-3" aria-hidden />
                    Realtime
                  </span>
                )}
                {linkedProject ? (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${PROJECT_STATUS_STYLE[linkedProject.status]}`}
                  >
                    {PROJECT_STATUS_LABEL[linkedProject.status]}
                  </span>
                ) : (
                  <span className="rounded-full border border-line-strong bg-surface px-2.5 py-0.5 text-xs font-medium text-fg-soft">
                    Workspace độc lập
                  </span>
                )}
                {canManage && linkedProject && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowStatusModal(true)}
                      className="btn btn-ghost px-2.5 py-1 text-xs"
                    >
                      Đổi trạng thái
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowDeadlineModal(true)}
                      className="btn btn-ghost px-2.5 py-1 text-xs"
                    >
                      Hạn bàn giao
                    </button>
                  </>
                )}
              </>
            )}
          </div>

          {meta?.description && (
            <p className="mt-1.5 text-sm text-fg-soft">{meta.description}</p>
          )}

          {meta && (
            <p className="mt-1.5 text-sm text-fg-muted">
              {linkedProject ? (
                <>
                  Dự án: <span>{linkedProject.projectName}</span>
                  {' | '}
                  {linkedProject.customerName || 'Chưa có khách hàng'}
                  {' | '}
                  Hạn bàn giao:{' '}
                  {linkedProject.deadline ? formatDeadlineDate(linkedProject.deadline) : 'chưa đặt'}
                  {' | '}
                </>
              ) : null}
              {meta.lead
                ? `Lead: ${meta.lead.displayName || meta.lead.username}`
                : 'Chưa gán Lead'}
              {' · '}
              {totalMemberCount} thành viên
            </p>
          )}
        </div>
      </Reveal>

      {isBoardLocked && (
        <div role="status" className="alert-warning">
          Dự án liên kết đã hoàn thành hoặc hủy — bảng công việc đang ở chế độ chỉ xem (bạn vẫn có
          thể bình luận trong thẻ).
        </div>
      )}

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
                if (isBoardLocked) return
                const source = event.operation.source
                const id = source?.id ? String(source.id) : null
                const entityType = source?.data?.entityType

                if (entityType === 'column') {
                  if (!canEditBoard) return
                  columnDragTokenRef.current += 1
                  setDraggingColumnId(id)
                  updateDraftColumns(columns)
                  return
                }

                const startCard = boardCards.find((c) => c._id === id)
                if (!startCard || !canDragCardItem(startCard)) return
                cardDragTokenRef.current += 1
                setDraggingCardId(id)
                updateDraftCards(boardCards)
              }}
              onDragOver={(event) => {
                // Bảng tự dựng bản xem trước bằng draftCards / draftColumns, nên tắt cơ chế
                // tự sắp xếp DOM của dnd-kit để hai bên không cùng sửa một DOM.
                event.preventDefault()
                if (isBoardLocked) return
                const source = event.operation.source
                const target = event.operation.target
                const sourceId = source?.id ? String(source.id) : ''
                const targetId = target?.id ? String(target.id) : ''
                if (!sourceId || !targetId || sourceId === targetId) return

                if (source?.data?.entityType === 'column') {
                  if (!canEditBoard) return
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
                  const finalCols = event.canceled ? null : draftColumnsRef.current

                  setDraggingColumnId(null)

                  if (!workspaceId || !canEditBoard || !finalCols) {
                    updateDraftColumns(null)
                    return
                  }
                  const nextIds = finalCols.map((c) => c._id)
                  const prevIds = columns.map((c) => c._id)
                  if (!nextIds.some((id, idx) => id !== prevIds[idx])) {
                    updateDraftColumns(null)
                    return
                  }

                  const colToken = ++columnDragTokenRef.current
                  void reorderColumns(workspaceId, nextIds).finally(() => {
                    if (columnDragTokenRef.current === colToken) updateDraftColumns(null)
                  })
                  return
                }

                const finalList = event.canceled || !sourceId ? null : draftCardsRef.current

                setDraggingCardId(null)

                const movedCard = finalList?.find((c) => c._id === sourceId)
                const sourceCard = boardCards.find((c) => c._id === sourceId)
                if (
                  !workspaceId ||
                  isBoardLocked ||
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

                const isMovingOutOfDone =
                  Boolean(originalCard) &&
                  doneColumnIds.has(originalCard!.columnId) &&
                  !doneColumnIds.has(movedCard.columnId)
                if (
                  projectRole === 'ADMIN' &&
                  isMovingOutOfDone &&
                  isCompletedInPastVnMonth(originalCard?.completedAt)
                ) {
                  setLockedMoveReason('')
                  setLockedMoveError(null)
                  setLockedMoveTarget({
                    cardId: sourceId,
                    cardTitle: originalCard?.title || movedCard.title,
                    targetColumnId: movedCard.columnId,
                    targetIndex: targetIndex >= 0 ? targetIndex : 0,
                  })
                  updateDraftCards(null)
                  return
                }

                const dragToken = ++cardDragTokenRef.current
                void moveCard(workspaceId, sourceId, {
                  targetColumnId: movedCard.columnId,
                  targetIndex: targetIndex >= 0 ? targetIndex : 0,
                }).finally(() => {
                  if (cardDragTokenRef.current === dragToken) updateDraftCards(null)
                })
              }}
            >
              <div className="flex items-stretch gap-4 overflow-x-auto pb-3">
                {displayedColumns.map((column, index) => (
                  <BoardColumnLane
                    key={column._id}
                    column={column}
                    cards={displayedCards.filter((c) => c.columnId === column._id)}
                    index={index}
                    canManage={canEditBoard}
                    canCreateCard={
                      !isBoardLocked && (isManagerRole || (isMemberRole && !column.isDone))
                    }
                    canDragCard={canDragCardItem}
                    saving={saving || cardSubmitting}
                    onRename={(name) =>
                      workspaceId && canEditBoard
                        ? updateColumn(workspaceId, column._id, { name })
                        : Promise.resolve(false)
                    }
                    onToggleDone={() =>
                      workspaceId &&
                      canEditBoard &&
                      void updateColumn(workspaceId, column._id, { isDone: !column.isDone })
                    }
                    onDelete={() => handleDelete(column._id, column.name)}
                    onOpenCreateCard={(colId) => setCreatingInColumnId(colId)}
                    onOpenCard={(cardId) => workspaceId && void openCardModal(workspaceId, cardId)}
                  />
                ))}

                {canAddColumn && (
                  <form
                    onSubmit={handleAdd}
                    className="surface flex w-72 shrink-0 flex-col gap-3 self-start p-3"
                    aria-label="Thêm cột mới"
                  >
                    <h3 className="text-sm font-semibold text-fg">Thêm cột</h3>
                    <input
                      value={newName}
                      maxLength={50}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Tên cột"
                      className="field h-10"
                      aria-label="Tên cột mới"
                    />
                    <label className="flex items-center gap-2 text-xs text-fg-soft">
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
                      className="gap-1.5 btn btn-primary" title={saving ? 'Đang thêm...' : 'Thêm cột'}>
                      <IconPlus className="size-4 shrink-0" aria-hidden />
                      <span className="max-sm:sr-only">{saving ? 'Đang thêm...' : 'Thêm cột'}</span>
                    </button>
                    <p className="text-xs text-fg-muted">
                      {columns.length}/{MAX_BOARD_COLUMNS} cột
                    </p>
                  </form>
                )}
              </div>

              <DragOverlay>
                {draggingCard && (
                  <div className="w-80 rotate-2 scale-[1.02] cursor-grabbing rounded-xl border border-success bg-surface p-3 opacity-85 shadow-2xl transition-transform">
                    <CardVisualContent card={draggingCard} />
                  </div>
                )}
                {draggingColumn && (
                  <div className="surface flex w-80 rotate-2 scale-[1.02] cursor-grabbing flex-col gap-3 rounded-2xl border border-success p-3 opacity-85 shadow-2xl transition-transform">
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
            <p className="text-xs text-fg-muted">
              Chỉ quản trị viên hoặc Lead của workspace mới chỉnh sửa được các cột của bảng.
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
                <h2 className="text-base font-semibold text-fg">
                  Danh sách thành viên workspace
                </h2>
                <p className="text-xs text-fg-muted">
                  Quản lý thành viên và vai trò (Lead / Thành viên / Chỉ xem) trong workspace này.
                </p>
              </div>
              {canManage && workspaceId && (
                <button
                  type="button"
                  onClick={() => setShowAddMemberModal(true)}
                  className="gap-1.5 btn btn-soft px-3.5 py-1.5 text-xs" title={'Thêm thành viên'}>
                  <IconPlus className="size-4 shrink-0" aria-hidden />
                  <span className="max-sm:sr-only">Thêm thành viên</span>
                </button>
              )}
            </div>

            {loadingMembers && detailedMembers.length === 0 ? (
              <div className="space-y-2" role="status" aria-label="Đang tải thành viên">
                <div className="shimmer h-14 rounded-xl" />
                <div className="shimmer h-14 rounded-xl" />
              </div>
            ) : detailedMembers.length === 0 ? (
              <p className="py-6 text-center text-sm text-fg-muted">
                Workspace chưa có thành viên nào.
              </p>
            ) : (
              <div className="divide-y divide-line/5 rounded-xl border border-line">
                {detailedMembers.map((m) => {
                  const memberUser = typeof m.user === 'object' && m.user ? m.user : null
                  const name = memberUser
                    ? memberUser.displayName || memberUser.username
                    : 'Tài khoản không còn tồn tại'
                  const username = memberUser?.username ? `@${memberUser.username}` : '-'
                  const isBusy = busyMemberId === m._id || workspaceSaving
                  // Chỉ tài khoản có quyền làm Lead mới chọn được LEAD (nếu API không trả quyền thì để server kiểm tra)
                  const isPmAccount = memberUser?.permissions
                    ? memberUser.permissions.includes(PERM.projectLead)
                    : true
                  const isInactive = memberUser?.isActive === false

                  return (
                    <div
                      key={m._id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                            m.role === 'LEAD'
                              ? 'bg-success/15 text-success'
                              : 'bg-hover'
                          }`}
                        >
                          {name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-medium text-fg">{name}</p>
                            {isInactive && (
                              <span className="rounded bg-danger/15 px-1.5 py-0.5 text-[10px] font-medium text-danger">
                                Đã khóa
                              </span>
                            )}
                          </div>
                          <p className="truncate text-xs text-fg-muted">
                            {username}
                            {memberUser?.email ? ` · ${memberUser.email}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5">
                        {canManage ? (
                          <>
                            <select
                              aria-label={`Vai trò của ${name}`}
                              value={m.role}
                              disabled={isBusy || !memberUser}
                              onChange={(e) =>
                                void handleChangeMemberRole(
                                  m,
                                  e.target.value as WorkspaceMemberRole
                                )
                              }
                              className="field h-8 min-w-36 py-0 text-xs"
                            >
                              <option value="LEAD" disabled={!isPmAccount}>
                                Phụ trách (KT)
                              </option>
                              <option value="MEMBER">Thành viên</option>
                              <option value="VIEWER">Chỉ xem</option>
                            </select>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRemoveMember(m)}
                              className="gap-1.5 btn btn-danger px-2.5 py-1 text-xs" title={busyMemberId === m._id ? 'Đang xóa...' : 'Xóa'}>
                              <IconTrash2 className="size-4 shrink-0" aria-hidden />
                              <span className="max-sm:sr-only">{busyMemberId === m._id ? 'Đang xóa...' : 'Xóa'}</span>
                            </button>
                          </>
                        ) : (
                          <span
                            className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                              m.role === 'LEAD'
                                ? 'border border-success/40 bg-success/15 text-success'
                                : 'border border-line bg-surface text-fg-soft'
                            }`}
                          >
                            {MEMBER_ROLE_LABEL[m.role]}
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </Reveal>
      )}

      {showAddMemberModal && workspaceId && (
        <AddWorkspaceMemberModal
          workspaceId={workspaceId}
          existingUserIds={existingMemberUserIds}
          onAdded={() => {
            if (workspaceId) void fetchBoard(workspaceId)
          }}
          onClose={() => setShowAddMemberModal(false)}
        />
      )}

      {showSettingsModal && meta && (
        <WorkspaceSettingsModal
          workspace={meta}
          onArchived={() => navigate('/workspace')}
          onClose={() => {
            setShowSettingsModal(false)
            if (workspaceId) void fetchBoard(workspaceId)
          }}
        />
      )}

      {linkedProject && meta && showStatusModal && (
        <ProjectStatusModal
          projectName={linkedProject.projectName}
          currentStatus={linkedProject.status}
          canReopen={hasPermission(user, PERM.projectReopen)}
          onSubmit={(status, reason) =>
            updateProjectStatus(linkedProject._id, { status, reason })
          }
          onClose={() => setShowStatusModal(false)}
        />
      )}

      {linkedProject && meta && showDeadlineModal && (
        <ProjectDeadlineModal
          projectName={linkedProject.projectName}
          currentDeadline={linkedProject.deadline}
          onSubmit={(deadline) => updateProjectDeadline(linkedProject._id, deadline)}
          onClose={() => setShowDeadlineModal(false)}
        />
      )}

      {workspaceId && creatingInColumnId && !isBoardLocked && (
        <CreateCardModal
          columns={isManagerRole ? columns : columns.filter((col) => !col.isDone)}
          canAssign={isManagerRole}
          defaultColumnId={creatingInColumnId}
          projectMembers={assignableMembers}
          submitting={cardSubmitting}
          onCreate={(payload) => createCard(workspaceId, payload)}
          onClose={() => setCreatingInColumnId(null)}
        />
      )}

      {workspaceId && activeCard && (
        <CardDetailModal
          key={activeCard._id}
          workspaceId={workspaceId}
          card={activeCard}
          comments={comments}
          loadingDetail={loadingDetail}
          submitting={cardSubmitting}
          readOnly={isBoardLocked}
          isViewer={isViewer}
          currentUserId={user?._id}
          projectRole={projectRole}
          projectMembers={assignableMembers}
          onClose={closeCardModal}
        />
      )}

      {workspaceId && lockedMoveTarget && (
        <FormModal
          title="Di chuyển thẻ đã hoàn thành tháng trước"
          description={`Thẻ "${lockedMoveTarget.cardTitle}" thuộc kỳ KPI đã qua. Vui lòng nhập lý do trước khi chuyển ra khỏi cột hoàn thành.`}
          onClose={() => setLockedMoveTarget(null)}
          maxWidth="max-w-md"
          busy={cardSubmitting}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const reason = lockedMoveReason.trim()
              if (!reason) {
                setLockedMoveError('Vui lòng nhập lý do di chuyển.')
                return
              }
              const ok = await moveCard(workspaceId, lockedMoveTarget.cardId, {
                targetColumnId: lockedMoveTarget.targetColumnId,
                targetIndex: lockedMoveTarget.targetIndex,
                reason,
              })
              if (ok) setLockedMoveTarget(null)
            }}
            className="space-y-3"
          >
            {lockedMoveError && (
              <div role="alert" className="alert-error py-2 text-xs">
                {lockedMoveError}
              </div>
            )}
            <div>
              <label className="label" htmlFor="locked-move-reason">
                Lý do di chuyển *
              </label>
              <textarea
                id="locked-move-reason"
                rows={3}
                autoFocus
                required
                value={lockedMoveReason}
                onChange={(e) => {
                  setLockedMoveReason(e.target.value)
                  setLockedMoveError(null)
                }}
                className="field"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={cardSubmitting}
                onClick={() => setLockedMoveTarget(null)}
                className="btn btn-ghost text-sm"
              >
                Hủy
              </button>
              <button type="submit" disabled={cardSubmitting} className="btn btn-primary text-sm">
                {cardSubmitting ? 'Đang chuyển...' : 'Xác nhận chuyển'}
              </button>
            </div>
          </form>
        </FormModal>
      )}
    </div>
  )
}