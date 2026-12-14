import { useNavigate } from 'react-router-dom'
import type { Project, ProjectServiceItem } from '../../types/project'
import { formatVND } from '../../utils/format'
import { PROJECT_STATUS } from '../../utils/serviceItem'
import { Reveal } from '../Animation/Reveal'
import { ServiceItemsTable } from '../Project/ServiceItemTable'
import { Badge } from '../ui/Badge'

interface Props {
  projects: Project[]
  canEdit: boolean
  onRenewItem: (projectId: string, item: ProjectServiceItem) => void
  onCancelItem: (projectId: string, item: ProjectServiceItem) => void
  onUndoCancelItem: (projectId: string, item: ProjectServiceItem) => void
}

export function CustomerProjectsSection({
  projects,
  canEdit,
  onRenewItem,
  onCancelItem,
  onUndoCancelItem,
}: Props) {
  const navigate = useNavigate()

  return (
    <div className="space-y-4">
      <h2 className="text-base font-semibold text-mist-100">
        Dự Án Đã Đặt ({projects.length})
      </h2>

      {projects.length === 0 ? (
        <Reveal>
          <div className="surface p-8 text-center text-sm text-mist-400">
            Khách hàng này chưa có dự án nào.
          </div>
        </Reveal>
      ) : (
        <div className="space-y-5">
          {projects.map((project) => {
            const badge = PROJECT_STATUS[project.status] || {
              label: project.status,
              className: 'border-ink-600 bg-ink-700 text-mist-300',
            }

            return (
              <Reveal key={project._id}>
                <div className="surface space-y-4 p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-700 pb-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="text-base font-semibold text-mist-100">
                        {project.projectName}
                      </h3>
                      <Badge className={badge.className}>{badge.label}</Badge>
                      <span className="text-xs text-mist-400">
                        · Tổng thu:{' '}
                        <strong className="font-semibold text-rev tabular-nums">
                          {formatVND(project.financials?.grandTotal)}
                        </strong>
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => navigate(`/projects/${project._id}`)}
                      className="btn btn-primary"
                    >
                      Xem chi tiết project →
                    </button>
                  </div>

                  {!project.serviceItems || project.serviceItems.length === 0 ? (
                    <p className="py-4 text-center text-xs text-mist-400">
                      Dự án này chưa có gói dịch vụ nào.
                    </p>
                  ) : (
                    <ServiceItemsTable
                      items={project.serviceItems}
                      canEdit={canEdit}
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