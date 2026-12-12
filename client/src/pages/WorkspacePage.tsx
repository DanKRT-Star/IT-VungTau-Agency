import { useEffect, useMemo, useState } from 'react'
import { Reveal } from '../components/Animation/Reveal'
import { WorkspaceBoardCard } from '../components/Workspace/WorkspaceBoardCard'
import { RecurringTargetsTab } from '../components/Workspace/RecurringTargetsTab'
import { ListToolbar } from '../components/ui/ListToolbar'
import { SegmentedTabs } from '../components/ui/SegmentedTabs'
import { useAuthStore } from '../stores/useAuthStore'
import { useTargetStore } from '../stores/useTargetStore'
import { useWorkspaceStore } from '../stores/useWorkspaceStore'
import { matchesSearch } from '../utils/search'
import { PROJECT_STATUS_LABEL } from '../utils/workspace'
import type { Project } from '../types/project'

type WorkspaceTab = 'BOARDS' | 'TARGETS'

export function WorkspacePage() {
  const user = useAuthStore((s) => s.user)
  const { boards, ownerId, loading, error, fetchWorkspace } = useWorkspaceStore()
  const { staffOptions, fetchStaff } = useTargetStore()

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('BOARDS')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'' | Project['status']>('')

  const canManageTargets = user?.role === 'admin' || user?.role === 'pm'

  useEffect(() => {
    void fetchWorkspace()
  }, [fetchWorkspace])

  useEffect(() => {
    if (!canManageTargets) return
    void fetchStaff()
  }, [canManageTargets, fetchStaff])

  // Dữ liệu của tài khoản khác (đăng nhập lại trong cùng phiên) thì không hiển thị
  const myBoards = useMemo(
    () => (ownerId !== null && ownerId === user?._id ? boards : []),
    [boards, ownerId, user?._id]
  )

  const visibleBoards = useMemo(
    () =>
      myBoards.filter(
        (board) =>
          (!statusFilter || board.projectStatus === statusFilter) &&
          matchesSearch(
            query,
            board.projectName,
            board.customerName,
            board.lead?.displayName ?? '',
            board.lead?.username ?? ''
          )
      ),
    [myBoards, query, statusFilter]
  )

  const isAdmin = user?.role === 'admin'

  const tabOptions = useMemo(
    () => [
      { value: 'BOARDS' as const, label: `Bảng dự án (${myBoards.length})` },
      { value: 'TARGETS' as const, label: 'Chỉ tiêu định kỳ' },
    ],
    [myBoards.length]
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
        <RecurringTargetsTab canManage={canManageTargets} staffOptions={staffOptions} />
      ) : (
        <>
          {error && (
            <div role="alert" className="alert-error">
              {error}
            </div>
          )}

          <Reveal delay={40}>
            <ListToolbar
              query={query}
              onQueryChange={setQuery}
              placeholder="Tên dự án, khách hàng, PM..."
            >
              <label className="grid gap-1.5 text-xs font-medium text-mist-300">
                Trạng thái dự án
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as '' | Project['status'])}
                  className="field h-10 min-w-44"
                >
                  <option value="">Tất cả trạng thái</option>
                  {Object.entries(PROJECT_STATUS_LABEL).map(([status, label]) => (
                    <option key={status} value={status}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </ListToolbar>
          </Reveal>

          {loading && myBoards.length === 0 ? (
            <div
              className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
              role="status"
              aria-label="Đang tải workspace"
            >
              {[0, 1, 2].map((i) => (
                <div key={i} className="shimmer h-44 rounded-2xl" />
              ))}
            </div>
          ) : visibleBoards.length === 0 ? (
            <div className="surface p-8 text-center text-sm text-mist-400">
              {myBoards.length === 0
                ? isAdmin
                  ? 'Chưa có dự án nào.'
                  : 'Bạn chưa phụ trách hoặc được mời vào dự án nào. Hãy nhờ PM thêm bạn vào dự án.'
                : 'Không tìm thấy bảng phù hợp với tìm kiếm hoặc bộ lọc.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {visibleBoards.map((board, i) => (
                <WorkspaceBoardCard key={board.projectId} board={board} index={i} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}