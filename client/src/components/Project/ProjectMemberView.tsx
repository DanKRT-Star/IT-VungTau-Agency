import { Reveal } from '../Animation/Reveal'
import { PROJECT_STATUS } from '../../utils/serviceItem'
import type { Project, ProjectServiceItem } from '../../types/project'
import { ProjectMembersSection } from './ProjectMembersSection'

const ITEM_STATUS_LABEL: Record<string, string> = {
  ACTIVE: 'Đang hoạt động',
  EXPIRING_SOON: 'Sắp hết hạn',
  EXPIRED: 'Hết hạn',
  RENEWED: 'Đã gia hạn',
  CANCELLED: 'Đã hủy',
}

const formatDate = (value?: string) =>
  value ? new Date(value).toLocaleDateString('vi-VN') : '-'

const nameOf = (value: ProjectServiceItem['serviceId'] | ProjectServiceItem['vendorId']) =>
  typeof value === 'object' && value ? value.name : '-'

interface ProjectMemberViewProps {
  project: Project
  onBack: () => void
}

export function ProjectMemberView({ project, onBack }: ProjectMemberViewProps) {
  const customerName =
    typeof project.customerId === 'object' && project.customerId
      ? project.customerId.fullName
      : '-'
  const statusLabel =
    (PROJECT_STATUS as Record<string, { label: string }>)[project.status]?.label ?? project.status

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center text-xs font-medium text-mist-400 transition-colors hover:text-mist-100"
      >
        ← Quay lại danh sách Dự án
      </button>

      <Reveal>
        <div className="surface p-5">
          <h1 className="text-lg font-semibold tracking-tight text-mist-100">
            {project.projectName}
          </h1>
          <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-xs text-mist-400">Khách hàng</dt>
              <dd className="mt-0.5 break-words text-sm font-medium text-mist-100">
                {customerName}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-mist-400">Trạng thái</dt>
              <dd className="mt-0.5 text-sm font-medium text-mist-100">{statusLabel}</dd>
            </div>
          </dl>
        </div>
      </Reveal>

      <Reveal delay={80}>
        <div className="surface p-5">
          <h2 className="text-base font-semibold text-mist-100">Dịch vụ của dự án</h2>

          {project.serviceItems.length === 0 ? (
            <p className="mt-3 text-sm text-mist-400">Dự án chưa có gói dịch vụ nào.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="text-xs text-mist-400">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Gói</th>
                    <th className="py-2 pr-4 font-medium">Dịch vụ</th>
                    <th className="py-2 pr-4 font-medium">Nhà cung cấp</th>
                    <th className="py-2 pr-4 font-medium">Bắt đầu</th>
                    <th className="py-2 pr-4 font-medium">Hết hạn</th>
                    <th className="py-2 font-medium">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="text-mist-100">
                  {project.serviceItems.map((item, index) => (
                    <tr key={item._id ?? index} className="border-t border-white/5">
                      <td className="py-2 pr-4 font-medium">{item.packageName}</td>
                      <td className="py-2 pr-4">{nameOf(item.serviceId)}</td>
                      <td className="py-2 pr-4">{nameOf(item.vendorId)}</td>
                      <td className="py-2 pr-4">{formatDate(item.startDate)}</td>
                      <td className="py-2 pr-4">{formatDate(item.endDate)}</td>
                      <td className="py-2">
                        {(item.status && ITEM_STATUS_LABEL[item.status]) || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Reveal>
      <ProjectMembersSection project={project}/>
    </div>
  )
}