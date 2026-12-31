import { Plus as IconPlus, Trash2 as IconTrash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuthStore } from '../../stores/useAuthStore'
import { useProjectStore } from '../../stores/useProjectStore'
import { getProjectPermissions } from '../../utils/projectPermissions'
import type { Project, ProjectMemberItem } from '../../types/project'
import { AddProjectMemberModal } from './AddProjectMemberModal'
import { WorkspaceCreateModal } from '../Workspace/WorkspaceCreateModal'
import { Badge } from '../ui/Badge'
import { Reveal } from '../Dashboard'
import { hasPermission, PERM } from '../../utils/permissions'

interface ProjectMembersSectionProps {
  project: Project
  onRemoveMember?: (member: ProjectMemberItem) => Promise<void> | void
  removingMemberId?: string | null
}

function ContactAvatar({ name, muted = false }: { name: string; muted?: boolean }) {
  const initial = name.trim().charAt(0).toUpperCase() || '?'
  return (
    <span
      aria-hidden="true"
      className={`mx-auto flex h-14 w-14 shrink-0 items-center justify-center rounded-full border text-lg font-semibold ${
        muted
          ? 'border-line-strong bg-hover text-fg-muted'
          : 'border-success/35 bg-success/15 text-success'
      }`}
    >
      {initial}
    </span>
  )
}

const ROLE_BADGE_LABEL: Record<ProjectMemberItem['role'], string> = {
  LEAD: 'Lead / KT',
  MEMBER: 'Thành viên',
  VIEWER: 'Chỉ xem',
}

export function ProjectMembersSection({
  project,
  onRemoveMember,
  removingMemberId = null,
}: ProjectMembersSectionProps) {
  const user = useAuthStore((s) => s.user)
  const fetchProjectById = useProjectStore((s) => s.fetchProjectById)
  const { isLead } = getProjectPermissions(project, user)
  // Quản lý thành viên (workspace): cần workspace.manage và (toàn quyền mọi workspace hoặc là Lead dự án)
  const canManageMembers =
    hasPermission(user, PERM.workspaceManage) &&
    (hasPermission(user, PERM.workspaceAccessAll) || isLead)
  const [showAddModal, setShowAddModal] = useState(false)
  const [showCreateWorkspaceModal, setShowCreateWorkspaceModal] = useState(false)

  const workspace = project.workspace ?? null
  const lead = project.leadId && typeof project.leadId === 'object' ? project.leadId : null
  const members = project.members ?? []

  // WorkspaceMember đã chứa cả LEAD; chỉ hiển thị card fallback cho project.leadId nếu chưa có trong members
  const leadAlreadyInMembers = Boolean(
    lead &&
      members.some((m) => {
        const uid = typeof m.user === 'object' && m.user ? m.user._id : m.user
        return uid === lead._id
      })
  )
  const showFallbackLead = Boolean(lead) && !leadAlreadyInMembers
  const hasAnyRow = showFallbackLead || members.length > 0
  const leadName = lead ? lead.displayName || lead.username : ''
  let cardIndex = 0

  return (
    <Reveal>
      <div className="min-w-0 space-y-3 surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-fg">
              Thành viên & Workspace liên kết
            </h2>
            {workspace ? (
              <p className="mt-0.5 text-xs text-fg-muted">
                Đang liên kết workspace:{' '}
                <Link
                  to={`/workspace/${workspace._id}`}
                  className="font-medium text-success hover:underline"
                >
                  {workspace.name} →
                </Link>
              </p>
            ) : (
              <p className="mt-0.5 text-xs text-fg-muted">
                Dự án chưa liên kết với workspace nào. Thành viên làm việc được quản lý theo
                workspace.
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            {workspace && (
              <Link to={`/workspace/${workspace._id}`} className="btn btn-ghost shrink-0 text-xs">
                Mở Workspace
              </Link>
            )}
            {canManageMembers && workspace && (
              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className="gap-1.5 btn btn-soft shrink-0 px-3 py-1.5 text-xs" title={'Thêm thành viên'}>
                <IconPlus className="size-4 shrink-0" aria-hidden />
                <span className="max-sm:sr-only">Thêm thành viên</span>
              </button>
            )}
            {canManageMembers && !workspace && (
              <button
                type="button"
                onClick={() => setShowCreateWorkspaceModal(true)}
                className="gap-1.5 btn btn-soft shrink-0 px-3 py-1.5 text-xs" title={'Tạo workspace cho dự án'}>
                <IconPlus className="size-4 shrink-0" aria-hidden />
                <span className="max-sm:sr-only">Tạo workspace cho dự án</span>
              </button>
            )}
          </div>
        </div>

        {!hasAnyRow ? (
          <div className="rounded-xl p-4 text-center text-sm text-fg-muted">
            {workspace
              ? 'Workspace liên kết chưa có thành viên nào.'
              : 'Chưa có workspace liên kết hay thành viên nào.'}
          </div>
        ) : (
          <div className="flex w-full min-w-0 flex-nowrap gap-3 overflow-x-auto pb-1">
            {showFallbackLead &&
              lead &&
              (() => {
                const idx = cardIndex++
                return (
                  <div
                    key={`lead-${lead._id || lead.username}`}
                    data-index={idx}
                    style={{ '--stagger-index': idx } as React.CSSProperties}
                    className="flex min-h-52 w-40 shrink-0 flex-col justify-between gap-2 rounded-xl surface p-3 text-center"
                  >
                    <div className="flex w-full justify-center">
                      <span className="inline-flex max-w-full items-center rounded-full border border-success/40 bg-success/15 px-2 py-0.5 text-center text-[10px] leading-tight font-medium text-success">
                        Kĩ thuật phụ trách
                      </span>
                    </div>

                    <div className="my-auto flex w-full min-w-0 flex-col items-center gap-2">
                      <ContactAvatar name={leadName} />
                      <div className="w-full min-w-0">
                        <p className="truncate text-sm font-medium text-fg">{leadName}</p>
                        <p className="mt-0.5 truncate text-xs text-fg-muted">
                          {lead.email || `@${lead.username}`}
                        </p>
                      </div>
                    </div>

                    <div className="h-6 shrink-0" />
                  </div>
                )
              })()}

            {members.map((m) => {
              const idx = cardIndex++
              const memberUser = typeof m.user === 'object' && m.user ? m.user : null
              const name = memberUser
                ? memberUser.displayName || memberUser.username
                : 'Tài khoản không còn tồn tại'
              const contactSub =
                memberUser?.email || (memberUser?.username ? `@${memberUser.username}` : '-')
              const roleLabel = ROLE_BADGE_LABEL[m.role] || m.role
              const isBusy = removingMemberId === m._id

              return (
                <div
                  key={m._id}
                  data-index={idx}
                  style={{ '--stagger-index': idx } as React.CSSProperties}
                  className="flex min-h-52 w-40 shrink-0 flex-col justify-between gap-2 rounded-xl surface p-3 text-center"
                >
                  <div className="flex w-full justify-center">
                    <Badge tone={m.role === 'LEAD' ? 'success' : 'neutral'}>{roleLabel}</Badge>
                  </div>

                  <div className="my-auto flex w-full min-w-0 flex-col items-center gap-2">
                    <ContactAvatar name={name} muted={!memberUser} />
                    <div className="w-full min-w-0">
                      <p className="truncate text-sm font-medium text-fg">{name}</p>
                      <p className="mt-0.5 truncate text-xs text-fg-muted">{contactSub}</p>
                    </div>
                  </div>

                  {canManageMembers && workspace ? (
                    <button
                      type="button"
                      disabled={isBusy || !onRemoveMember}
                      onClick={() => onRemoveMember?.(m)}
                      className="gap-1.5 btn btn-danger h-6 w-full shrink-0 py-0 text-xs disabled:opacity-50"
                    >
                      <IconTrash2 className="size-4 shrink-0" aria-hidden />
                      <span>{isBusy ? 'Đang xóa...' : 'Xóa'}</span>
                    </button>
                  ) : (
                    <div className="h-6 shrink-0" />
                  )}
                </div>
              )
            })}
          </div>
        )}

        {showAddModal && workspace && (
          <AddProjectMemberModal project={project} onClose={() => setShowAddModal(false)} />
        )}

        {showCreateWorkspaceModal && (
          <WorkspaceCreateModal
            defaultProjectId={project._id}
            defaultName={project.projectName.slice(0, 100)}
            onCreated={() => {
              void fetchProjectById(project._id)
            }}
            onClose={() => setShowCreateWorkspaceModal(false)}
          />
        )}
      </div>
    </Reveal>
  )
}
