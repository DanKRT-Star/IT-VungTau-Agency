import { Eye as IconEye } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { Project, ProjectServiceItem } from '../../types/project'
import { formatVND } from '../../utils/format'
import { PROJECT_STATUS } from '../../utils/serviceItem'
import { Reveal } from '../Animation/Reveal'
import { ServiceItemsTable } from '../Project/ServiceItemTable'
import { Badge } from '../ui/Badge'

interface Props {
  projects: Project[]
  canEditProject: (project: Project) => boolean
  onRenewItem: (projectId: string, item: ProjectServiceItem) => void
  onCancelItem: (projectId: string, item: ProjectServiceItem) => void
  onUndoCancelItem: (projectId: string, item: ProjectServiceItem) => void
}

export function CustomerProjectsSection({
  projects,
  canEditProject,
  onRenewItem,
  onCancelItem,
  onUndoCancelItem,
}: Props) {
  const navigate = useNavigate()

  return (
    <div className="space-y-4">
      <h2 className="text-base font-semibold text-fg">
        Dự Án Đã Đặt ({projects.length})
      </h2>

      {projects.length === 0 ? (
        <Reveal>
          <div className="surface p-8 text-center text-sm text-fg-muted">
            Khách hàng này chưa có dự án nào.
          </div>
        </Reveal>
      ) : (
        <div className="space-y-5">
          {projects.map((project) => {
            const badge = PROJECT_STATUS[project.status] || {
              label: project.status,
              className: 'border-line-strong bg-hover text-fg-soft',
            }

            return (
              <Reveal key={project._id}>
                <div className="surface space-y-4 p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="text-base font-semibold text-fg">
                        {project.projectName}
                      </h3>
                      <Badge className={badge.className}>{badge.label}</Badge>
                      <span className="text-xs text-fg-muted">
                        · Tổng thu:{' '}
                        <strong className="font-semibold text-success tabular-nums">
                          {formatVND(project.financials?.grandTotal)}
                        </strong>
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => navigate(`/projects/${project._id}`)}
                      className="gap-1.5 btn btn-primary" title={'Xem chi tiết project →'}>
                      <IconEye className="size-4 shrink-0" aria-hidden />
                      <span className="max-sm:sr-only">Xem chi tiết project →</span>
                    </button>
                  </div>

                  {!project.serviceItems || project.serviceItems.length === 0 ? (
                    <p className="py-4 text-center text-xs text-fg-muted">
                      Dự án này chưa có gói dịch vụ nào.
                    </p>
                  ) : (
                    <ServiceItemsTable
                      items={project.serviceItems}
                      canEdit={canEditProject(project)}
                      onRenew={(item) => onRenewItem(project._id, item)}
                      onCancel={(item) => onCancelItem(project._id, item)}
                      onUndoCancel={(item) => onUndoCancelItem(project._id, item)}
                    />
                  )}
                </div>
              </Reveal>
            )
          })}
        </div>
      )}
    </div>
  )
}