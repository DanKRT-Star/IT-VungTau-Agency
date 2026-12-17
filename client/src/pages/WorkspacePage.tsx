import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Reveal } from '../components/Animation/Reveal'
import { WorkspaceBoardCard } from '../components/Workspace/WorkspaceBoardCard'
import { WorkspaceCreateModal } from '../components/Workspace/WorkspaceCreateModal'
import { RecurringTargetsTab } from '../components/Workspace/RecurringTargetsTab'
import { ListToolbar } from '../components/ui/ListToolbar'
import { PaginationBar } from '../components/ui/PaginationBar'
import { SegmentedTabs } from '../components/ui/SegmentedTabs'
import { useAuthStore } from '../stores/useAuthStore'
import { usePermissions } from '../hooks/usePermissions'
import { usePagedListState } from '../hooks/usePagedListState'
import { useTargetStore } from '../stores/useTargetStore'
import { useWorkspaceStore } from '../stores/useWorkspaceStore'
import { WORKSPACE_PAGE_SIZE } from '../types/pagination'
import { PROJECT_STATUS_LABEL } from '../utils/workspace'
import type { Project } from '../types/project'

type WorkspaceTab = 'BOARDS' | 'TARGETS'
type WorkspaceFilter = '' | 'STANDALONE' | Project['status']

export function WorkspacePage() {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const { isAdmin, isManagerOrAdmin, canManageTargets } = usePermissions()
  const {
    paginatedBoards,
    pagination,
    ownerId,
    listLoading,
    error,
    fetchWorkspacePage,
  } = useWorkspaceStore()
  const { staffOptions, fetchStaff } = useTargetStore()

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('BOARDS')
  const { page, setPage, query, setQuery, debouncedQuery, submitSearch } = usePagedListState()
  const [statusFilter, setStatusFilter] = useState<WorkspaceFilter>('')
  const [showCreateModal, setShowCreateModal] = useState(false)

  useEffect(() => {
    void fetchWorkspacePage({
      page,
      pageSize: WORKSPACE_PAGE_SIZE,
      ...(debouncedQuery ? { q: debouncedQuery } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
    })
  }, [page, debouncedQuery, statusFilter, fetchWorkspacePage])

  useEffect(() => {
    if (!canManageTargets) return
    void fetchStaff()
  }, [canManageTargets, fetchStaff])

  // Dữ liệu của tài khoản khác (đăng nhập lại trong cùng phiên) thì không hiển thị
  const myBoards = useMemo(
    () => (ownerId !== null && ownerId === user?._id ? paginatedBoards : []),
    [paginatedBoards, ownerId, user?._id]
  )

  const hasFilter = Boolean(debouncedQuery || statusFilter)

  const tabOptions = useMemo(
    () => [
      { value: 'BOARDS' as const, label: `Workspace (${pagination.total})` },
      { value: 'TARGETS' as const, label: 'Chỉ tiêu định kỳ' },
    ],
    [pagination.total]
  )

  return (
    <div className="min-w-0 space-y-5">
      <Reveal>
        <SegmentedTabs
          ariaLabel="Chế độ xem Workspace"
          options={tabOptions}
          value={activeTab}
          onChange={setActiveTab}
        />
      </Reveal>

      {activeTab === 'TARGETS' ? (
        <RecurringTargetsTab
          canManage={canManageTargets}
          staffOptions={staffOptions}
          currentUserId={user?._id}
        />
      ) : (
        <>
          {error && (
            <div role="alert" className="alert-error">
              {error}
            </div>
          )}

          <Reveal delay={40}>
            <div className="flex flex-col items-start gap-3 md:flex-row md:items-end">
              <ListToolbar
                query={query}
                onQueryChange={setQuery}
                onSubmit={submitSearch}
                placeholder="Tên workspace, dự án, khách hàng, Lead..."
              >
                <label className="grid gap-1.5 text-xs font-medium text-mist-300">
                  Phân loại / Trạng thái
                  <select
                    value={statusFilter}
                    onChange={(e) => {
                      setStatusFilter(e.target.value as WorkspaceFilter)
                      setPage(1)
                    }}
                    className="field h-10 min-w-48"
                  >
                    <option value="">Tất cả workspace</option>
                    <option value="STANDALONE">Workspace độc lập</option>
                    {Object.entries(PROJECT_STATUS_LABEL).map(([status, label]) => (
                      <option key={status} value={status}>
                        Dự án: {label}
                      </option>
                    ))}
                  </select>
                </label>
              </ListToolbar>
              {activeTab === 'BOARDS' && isManagerOrAdmin && (
                <button
                  type="button"
                  onClick={() => setShowCreateModal(true)}
                  className="btn btn-soft h-10 text-nowrap text-sm"
                >
                  + Tạo workspace mới
                </button>
              )}
            </div>
          </Reveal>

          {listLoading ? (
            <div
              className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
              role="status"
              aria-label="Đang tải workspace"
            >
              {[0, 1, 2].map((i) => (
                <div key={i} className="shimmer h-44 rounded-2xl" />
              ))}
            </div>
          ) : myBoards.length === 0 ? (
            <div className="surface p-8 text-center text-sm text-mist-400">
              {!hasFilter
                ? isAdmin
                  ? 'Chưa có workspace nào.'
                  : 'Bạn chưa phụ trách hoặc được mời vào workspace nào. Hãy nhờ PM hoặc Admin thêm bạn vào workspace.'
                : 'Không tìm thấy workspace phù hợp với tìm kiếm hoặc bộ lọc.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {myBoards.map((board, i) => (
                <WorkspaceBoardCard key={board._id} board={board} index={i} />
              ))}
            </div>
          )}

          <PaginationBar
            pagination={pagination}
            loading={listLoading}
            itemLabel="workspace"
            onPageChange={setPage}
          />
        </>
      )}

      {showCreateModal && (
        <WorkspaceCreateModal
          onCreated={(created) => navigate(`/workspace/${created._id}`)}
          onClose={() => setShowCreateModal(false)}
        />
      )}
    </div>
  )
}
