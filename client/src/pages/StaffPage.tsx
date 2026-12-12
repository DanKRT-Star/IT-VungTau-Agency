import { useEffect, useState } from 'react'
import { StaffTable } from '../components/Staff/StaffTable'
import { StaffCreateModal } from '../components/Staff/StaffCreateModal'
import { StaffEditModal } from '../components/Staff/StaffEditModal'
import { KpiExportModal } from '../components/Staff/KpiExportModal'
import { Reveal } from '../components/Animation/Reveal'
import { ListToolbar } from '../components/ui/ListToolbar'
import { useAuthStore } from '../stores/useAuthStore'
import { useStaffStore } from '../stores/useStaffStore'
import { matchesSearch } from '../utils/search'
import type { StaffAccount } from '../types/auth'

const ROLE_LABELS = {
  pm: 'Project Manager',
  dev: 'Developer',
}

type RoleFilter = 'all' | 'dev' | 'pm'

export function StaffPage() {
  const token = useAuthStore((state) => state.accessToken)
  const {
    staffAccounts: staff,
    loading,
    saving: isSaving,
    busyUserId,
    error,
    clearError,
    fetchStaffAccounts,
    updateStaffAccount: saveStaff,
    deactivateStaffAccount,
  } = useStaffStore()
  const [editingUser, setEditingUser] = useState<StaffAccount | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [showExport, setShowExport] = useState(false)
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all')

  useEffect(() => {
    void fetchStaffAccounts()
  }, [fetchStaffAccounts])

  const pageError =
    error ?? (!token ? 'Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.' : null)
  const visibleStaff = staff.filter((user) => {
    if (roleFilter !== 'all' && user.role !== roleFilter) return false
    return matchesSearch(
      query,
      user.displayName,
      user.username,
      user.email,
      user.phone,
      ROLE_LABELS[user.role]
    )
  })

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
              placeholder="Tên, tên đăng nhập, email, điện thoại, vai trò..."
            >
              <label className="grid gap-1.5 text-xs font-medium text-mist-300">
                Vai trò
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value as RoleFilter)}
                  className="field h-10 min-w-44"
                >
                  <option value="all">Tất cả</option>
                  <option value="dev">Developer</option>
                  <option value="pm">Project Manager</option>
                </select>
              </label>
            </ListToolbar>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={() => setShowExport(true)}
              className="btn btn-ghost h-10 px-4 py-2 text-sm"
            >
              Xuất báo cáo KPI
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="btn btn-soft h-10 px-4 py-2 text-sm"
            >
              + Cấp tài khoản
            </button>
          </div>
        </div>
      </Reveal>

      <Reveal delay={80}>
        <StaffTable
          staff={visibleStaff}
          token={token}
          loading={loading}
          saving={isSaving}
          busyUserId={busyUserId}
          onEdit={(user) => {
            clearError()
            setEditingUser(user)
          }}
          onDeactivate={deactivateStaff}
          onActivate={activateStaff}
        />
      </Reveal>

      {showCreate && (
        <StaffCreateModal
          onCreated={() => void fetchStaffAccounts()}
          onClose={() => setShowCreate(false)}
        />
      )}

      {showExport && <KpiExportModal onClose={() => setShowExport(false)} />}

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
    </div>
  )
}