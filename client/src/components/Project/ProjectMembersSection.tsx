import { useState } from 'react'
import { useAuthStore } from '../../stores/useAuthStore'
import { getProjectPermissions } from '../../utils/projectPermissions'
import type { Project, ProjectMemberItem } from '../../types/project'
import { AddProjectMemberModal } from './AddProjectMemberModal'
import { Badge } from '../ui/Badge'
import { Reveal } from '../Dashboard'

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
          ? 'border-mist-700 bg-mist-800/60 text-mist-400'
          : 'border-rev/35 bg-rev/15 text-rev'
      }`}
    >
      {initial}
    </span>
  )
}

export function ProjectMembersSection({
  project,
  onRemoveMember,
  removingMemberId = null,
}: ProjectMembersSectionProps) {
  const user = useAuthStore((s) => s.user)
  const { isAdmin, isLead } = getProjectPermissions(project, user)
  const canManageMembers = isAdmin || isLead
  const [showAddModal, setShowAddModal] = useState(false)

  const lead = project.leadId && typeof project.leadId === 'object' ? project.leadId : null
  const members = project.members ?? []
  const hasAnyRow = Boolean(lead) || members.length > 0
  const leadName = lead ? lead.displayName || lead.username : ''
  let cardIndex = 0

  return (
    <Reveal>
      <div className="min-w-0 space-y-3 surface p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-mist-100">Danh sách thành viên dự án</h2>

          {canManageMembers && (
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="btn btn-soft shrink-0 px-3 py-1.5 text-xs"
            >
              + Thêm thành viên
            </button>
          )}
        </div>

        {!hasAnyRow ? (
          <div className="rounded-xl p-4 text-center text-sm text-mist-400">
            Dự án chưa có Project Manager hay thành viên nào.
          </div>
        ) : (
          <div className="flex w-full min-w-0 flex-nowrap gap-3 overflow-x-auto pb-1">
            {lead && (() => {
              const idx = cardIndex++
              return (
                <div
                  key={`lead-${lead._id || lead.username}`}
                  data-index={idx}
                  style={{ '--stagger-index': idx } as React.CSSProperties}
                  className="relative flex aspect-3/4 w-40 shrink-0 flex-col justify-between rounded-xl surface p-3 text-center"
                >
                  <span className="absolute top-2.5 right-2.5 inline-flex items-center rounded-full border border-rev/40 bg-rev/15 px-2 py-0.5 text-[11px] font-medium text-rev">
                    PM
                  </span>

                  <div className="my-auto flex w-full min-w-0 flex-col items-center gap-2 pt-3">
                    <ContactAvatar name={leadName} />
                    <div className="w-full min-w-0">
                      <p className="truncate text-sm font-medium text-mist-100">{leadName}</p>
                      <p className="mt-0.5 truncate text-xs text-mist-400">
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
              const roleLabel = m.role === 'VIEWER' ? 'Chỉ xem' : 'Thành viên'
              const isBusy = removingMemberId === m._id

              return (
                <div
                  key={m._id}
                  data-index={idx}
                  style={{ '--stagger-index': idx } as React.CSSProperties}
                  className="relative flex aspect-3/4 w-40 shrink-0 flex-col justify-between rounded-xl surface p-3 text-center"
                >
                  <div className="absolute top-2.5 right-2.5">
                    <Badge tone="neutral">{roleLabel}</Badge>
                  </div>

                  <div className="my-auto flex w-full min-w-0 flex-col items-center gap-2 pt-3">
                    <ContactAvatar name={name} muted={!memberUser} />
                    <div className="w-full min-w-0">
                      <p className="truncate text-sm font-medium text-mist-100">{name}</p>
                      <p className="mt-0.5 truncate text-xs text-mist-400">{contactSub}</p>
                    </div>
                  </div>

                  {canManageMembers ? (
                    <button
                      type="button"
                      disabled={isBusy || !onRemoveMember}
                      onClick={() => onRemoveMember?.(m)}
                      className="btn btn-danger h-6 w-full shrink-0 py-0 text-xs disabled:opacity-50"
                    >
                      {isBusy ? 'Đang xóa...' : 'Xóa'}
                    </button>
                  ) : (
                    <div className="h-6 shrink-0" />
                  )}
                </div>
              )
            })}
          </div>
        )}

        {showAddModal && (
          <AddProjectMemberModal project={project} onClose={() => setShowAddModal(false)} />
        )}
      </div>
    </Reveal>
  )
}