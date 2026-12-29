import { useMemo } from 'react'
import { useProjectStore } from '../../stores/useProjectStore'
import type { Project } from '../../types/project'
import { AddWorkspaceMemberModal } from '../Workspace/AddWorkspaceMemberModal'

interface AddProjectMemberModalProps {
  project: Project
  onClose: () => void
}

export function AddProjectMemberModal({ project, onClose }: AddProjectMemberModalProps) {
  const fetchProjectById = useProjectStore((s) => s.fetchProjectById)
  const workspaceId = project.workspace?._id

  const existingUserIds = useMemo(
    () =>
      (project.members ?? [])
        .map((m) => (typeof m.user === 'object' && m.user ? m.user._id : m.user))
        .filter(Boolean)
        .map(String),
    [project.members]
  )

  if (!workspaceId) return null

  return (
    <AddWorkspaceMemberModal
      workspaceId={workspaceId}
      existingUserIds={existingUserIds}
      onAdded={() => {
        void fetchProjectById(project._id)
      }}
      onClose={onClose}
    />
  )
}
