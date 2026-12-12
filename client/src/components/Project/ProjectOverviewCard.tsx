import type { Project } from '../../types/project'
import { formatVND } from '../../utils/format'
import { PROJECT_STATUS } from '../../utils/serviceItem'

interface Props {
  project: Project
}

export function ProjectOverviewCard({ project }: Props) {
  const statusBadge = PROJECT_STATUS[project.status] || {
    label: project.status,
    className: 'border-ink-600 bg-ink-700 text-mist-300',
  }

  const customer =
    project.customerId && typeof project.customerId === 'object' ? project.customerId : null
  const customerFallbackName = typeof project.customerId === 'string' ? project.customerId : ''

  return (
    <div className="surface p-6">
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-mist-100">
              {project.projectName}
            </h1>
            <span
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${statusBadge.className}`}
            >
              {statusBadge.label}
            </span>
          </div>
          {(customer || customerFallbackName) && (
            <p className="mt-1.5 text-sm text-mist-400">
              Khách hàng:{' '}
              <span className="font-semibold text-mist-100">
                {customer?.fullName || customerFallbackName}
              </span>
              {customer?.phone && ` · ${customer.phone}`}
              {customer?.email && ` · ${customer.email}`}
            </p>
          )}
        </div>

        <div className="text-right text-xs text-mist-400">
          Ngày tạo:{' '}
          {project.createdAt ? new Date(project.createdAt).toLocaleDateString('vi-VN') : '-'}
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-4 rounded-xl border border-ink-700 bg-ink-900/60 p-4 text-xs sm:grid-cols-3 lg:grid-cols-6">
        <div>
          <span className="block text-mist-400">Phí làm web</span>
          <strong className="mt-1 block text-sm font-semibold text-mist-100 tabular-nums">
            {formatVND(project.websiteDevFee)}
          </strong>
        </div>
        <div>
          <span className="block text-mist-400">Chi phí làm web</span>
          <strong className="mt-1 block text-sm font-semibold text-mist-100 tabular-nums">
            {formatVND(project.websiteDevCost)}
          </strong>
        </div>
        <div>
          <span className="block text-mist-400">Giảm giá hóa đơn</span>
          <strong className="mt-1 block text-sm font-semibold text-warning tabular-nums">
            - {formatVND(project.discount)}
          </strong>
          <span className="mt-0.5 block text-[10px] text-mist-400">
            Chưa VAT: {formatVND(project.financials?.discountExVat)} · VAT:{' '}
            {formatVND(project.financials?.discountVat)}
          </span>
        </div>
        <div>
          <span className="block text-mist-400">VAT</span>
          <strong className="mt-1 block text-sm font-semibold text-mist-100 tabular-nums">
            {formatVND(project.financials?.vatAmount)}
          </strong>
        </div>
        <div>
          <span className="block text-mist-400">Tổng thu (gồm VAT)</span>
          <strong className="mt-1 block text-sm font-bold text-rev tabular-nums">
            {formatVND(project.financials?.grandTotal)}
          </strong>
        </div>
        <div>
          <span className="block text-mist-400">Lợi nhuận dự kiến</span>
          <strong className="mt-1 block text-sm font-bold text-profit tabular-nums">
            {formatVND(project.financials?.estimatedProfit)}
          </strong>
        </div>
      </div>
    </div>
  )
}