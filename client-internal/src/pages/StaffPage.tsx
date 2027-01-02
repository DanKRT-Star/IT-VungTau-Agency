import { Download as IconDownload, SlidersHorizontal } from 'lucide-react'
import { useEffect, useState } from 'react'
import { StaffTable } from '../components/Staff/StaffTable'
import { StaffCreateModal } from '../components/Staff/StaffCreateModal'
import { StaffEditModal } from '../components/Staff/StaffEditModal'
import { KpiConfigModal } from '../components/Staff/KpiConfigModal'
import { KpiExportModal } from '../components/Staff/KpiExportModal'
import { StaffResetPasswordModal } from '../components/Staff/StaffResetPasswordModal'
import { Reveal } from '../components/Animation/Reveal'
import { ListToolbar } from '../components/ui/ListToolbar'
import { PaginationBar } from '../components/ui/PaginationBar'
import { usePagedListState } from '../hooks/usePagedListState'
import { useAuthStore } from '../stores/useAuthStore'
import { useStaffStore } from '../stores/useStaffStore'
import { DEFAULT_PAGE_SIZE } from '../types/pagination'
import type { StaffAccount } from '../types/auth'
import { useRolePresets } from '../components/Staff/useRolePresets'
import { PERM, canManageStaffAccount, hasPermission } from '../utils/permissions'
import { usePermissions } from '../hooks/usePermissions'
import { useMobileCreateAction } from '../hooks/useMobileCreateAction'

type RoleFilter = string // 'all' hoặc khóa role của một mẫu quyền

export function StaffPage() {
  const token = useAuthStore((state) => state.accessToken)
  const currentUser = useAuthStore((state) => state.user)
  const { canViewStaff, canViewAllKpi, canManageStaff } = usePermissions()
  const { presets } = useRolePresets()
  const {
    paginatedStaffAccounts: staff,
    pagination,
    listLoading,
    saving: isSaving,
    busyUserId,
    error,
    clearError,
    fetchStaffAccountsPage,
    updateStaffAccount: saveStaff,
    deactivateStaffAccount,
    resetStaffPassword,
  } = useStaffStore()
  const [editingUser, setEditingUser] = useState<StaffAccount | null>(null)
  const [resettingUser, setResettingUser] = useState<StaffAccount | null>(null)
  const [showCreate, setShowCreate] = useState(false)

  useMobileCreateAction(
    canManageStaff ? 'Cấp tài khoản nhân viên' : null,
    canManageStaff
      ? () => {
          clearError()
          setShowCreate(true)
        }
      : null
  )
  const [showExport, setShowExport] = useState(false)
  const [showKpiConfig, setShowKpiConfig] = useState(false)
  const { page, setPage, query, setQuery, debouncedQuery, submitSearch } = usePagedListState()
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all')

  useEffect(() => {
    if (!canViewStaff) return
    void fetchStaffAccountsPage({
      page,
      pageSize: DEFAULT_PAGE_SIZE,
      ...(debouncedQuery ? { q: debouncedQuery } : {}),
      ...(roleFilter !== 'all' ? { role: roleFilter } : {}),
    })
  }, [canViewStaff, page, debouncedQuery, roleFilter, fetchStaffAccountsPage])

  // Đặt lại mật khẩu cần quyền riêng, không đụng tới chính mình và không vượt quyền của mình (backend kiểm tra lại)
  const canResetPassword = (user: StaffAccount) =>
    hasPermission(currentUser, PERM.staffResetPassword) && canManageStaffAccount(currentUser, user)

  const pageError =
    error ??
    (!token
      ? 'Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.'
      : !canViewStaff
        ? 'Tài khoản của bạn thiếu quyền "Xem danh sách nhân sự" nên chưa tải được danh sách.'
        : null)

  const deactivateStaff = (user: StaffAccount) => {
    const confirmed = window.confirm(
      `Vô hiệu hóa tài khoản ${user.displayName}? Người dùng sẽ bị đăng xuất; lịch sử kiểm toán vẫn được giữ.`
    )
    if (!confirmed) return
    void deactivateStaffAccount(user._id)
  }

  const activateStaff = (user: StaffAccount) =>
    saveStaff(user._id, {
      displayName: user.displayName,
      email: user.email,
      phone: user.phone || null,
      role: user.role,
      isActive: true,
    })

  return (
    <div className="min-w-0 space-y-5">
      {pageError && (
        <div role="alert" className="alert-error">
          {pageError}
        </div>
      )}

      <Reveal delay={40}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <ListToolbar
              query={query}
              onQueryChange={setQuery}
              onSubmit={submitSearch}
              placeholder="Tên, tên đăng nhập, email, điện thoại, vai trò..."
            >
              <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
                Vai trò
                <select
                  value={roleFilter}
                  onChange={(e) => {
                    setRoleFilter(e.target.value as RoleFilter)
                    setPage(1)
                  }}
                  className="field h-10"
                >
                  <option value="all">Tất cả</option>
                  {Object.entries(presets).map(([key, preset]) => (
                    <option key={key} value={key}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </label>
            </ListToolbar>
          </div>
          <div className="flex shrink-0 gap-2">
            {canViewAllKpi && (
              <>
                <button
                  type="button"
                  onClick={() => setShowKpiConfig(true)}
                  className="gap-1.5 btn btn-ghost h-10 px-4 py-2 text-sm"
                  title="Trọng số KPI"
                >
                  <SlidersHorizontal className="size-4 shrink-0" aria-hidden />
                  <span className="max-sm:sr-only">Trọng số KPI</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowExport(true)}
                  className="gap-1.5 btn btn-ghost h-10 px-4 py-2 text-sm" title={'Xuất báo cáo KPI'}>
                  <IconDownload className="size-4 shrink-0" aria-hidden />
                  <span className="max-sm:sr-only">Xuất báo cáo KPI</span>
                </button>
              </>
            )}
            {canManageStaff && (
              <button
                type="button"
                onClick={() => {
                  clearError()
                  setShowCreate(true)
                }}
                className="hidden btn btn-soft h-10 px-4 py-2 text-sm md:inline-flex"
              >
                + Cấp tài khoản
              </button>
            )}
          </div>
        </div>
      </Reveal>

      <Reveal delay={80}>
        <div className="space-y-4">
          <StaffTable
            staff={staff}
            token={token}
            loading={listLoading}
            saving={isSaving}
            busyUserId={busyUserId}
            onEdit={(user) => {
              clearError()
              setEditingUser(user)
            }}
            onDeactivate={deactivateStaff}
            onActivate={activateStaff}
            canManage={(user) => canManageStaff && canManageStaffAccount(currentUser, user)}
            canResetPassword={canResetPassword}
            onResetPassword={(user) => {
              clearError()
              setResettingUser(user)
            }}
          />
          <PaginationBar
            pagination={pagination}
            loading={listLoading}
            itemLabel="nhân sự"
            onPageChange={setPage}
          />
        </div>
      </Reveal>

      {showCreate && (
        <StaffCreateModal
          onCreated={() => {}}
          onClose={() => setShowCreate(false)}
        />
      )}

      {showExport && <KpiExportModal onClose={() => setShowExport(false)} />}

      {showKpiConfig && <KpiConfigModal onClose={() => setShowKpiConfig(false)} />}

      {editingUser && (
        <StaffEditModal
          key={editingUser._id}
          user={editingUser}
          loading={isSaving}
          error={error}
          onClose={() => setEditingUser(null)}
          onSave={(payload) => saveStaff(editingUser._id, payload)}
        />
      )}

      {resettingUser && (
        <StaffResetPasswordModal
          key={resettingUser._id}
          user={resettingUser}
          loading={isSaving}
          error={error}
          onClose={() => setResettingUser(null)}
          onSubmit={(newPassword) => resetStaffPassword(resettingUser._id, newPassword)}
        />
      )}
    </div>
  )
}
