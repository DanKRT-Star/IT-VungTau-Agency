import type { Project, ProjectServiceItem } from '../../../types/project'
import type { TicketType } from '../../../types/ticket'
import { periodLabel } from '../../../utils/projectDraft'

export function ProjectCancelSection({
  project,
  statusError,
  blockedItems,
}: {
  project: Project
  statusError: string | null
  blockedItems: ProjectServiceItem[]
}) {
  return (
    <div className="space-y-2 rounded-xl border border-line bg-subtle/40 p-4 text-xs">
      <h3 className="text-xs font-semibold tracking-wider text-fg-soft uppercase">
        Điều kiện hủy dự án: {project.projectName}
      </h3>
      {statusError ? (
        <div role="alert" className="alert-error py-2 text-xs">
          {statusError}
        </div>
      ) : blockedItems.length > 0 ? (
        <div role="alert" className="alert-warning space-y-1.5 py-2.5 text-xs">
          <p className="font-semibold">
            Chưa thể tạo yêu cầu hủy: còn {blockedItems.length} gói dịch vụ đang hoạt động hoặc chưa
            hết hạn.
          </p>
          <ul className="list-inside list-disc space-y-0.5 text-fg-soft">
            {blockedItems.map((item, idx) => (
              <li key={item._id || idx}>{item.packageName}</li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-fg-soft">
          {project.status === 'DRAFT' ? (
            <>
              Dự án đang chờ thanh toán. Khi Admin duyệt ticket, dự án và các hóa đơn chưa thanh
              toán sẽ chuyển sang <strong className="text-fg">Đã hủy</strong>.
            </>
          ) : (
            <>
              Tất cả gói dịch vụ của dự án đã được hủy hoặc đã hết hạn. Khi Admin duyệt ticket, dự
              án sẽ chuyển sang <strong className="text-fg">Đã hủy</strong> và hủy các hóa đơn chưa
              thu (nếu có).
            </>
          )}
        </div>
      )}
    </div>
  )
}

export function ServiceItemSelectionSection({
  type,
  cancelAction,
  eligibleProjectItems,
  itemSelections,
  onCancelActionChange,
  onItemSelectionsChange,
}: {
  type: Extract<TicketType, 'SERVICE_RENEW' | 'SERVICE_CANCEL'>
  cancelAction: 'CANCEL' | 'UNDO_CANCEL'
  eligibleProjectItems: ProjectServiceItem[]
  itemSelections: Record<string, { checked: boolean; duration: number }>
  onCancelActionChange: (next: 'CANCEL' | 'UNDO_CANCEL') => void
  onItemSelectionsChange: (
    updater:
      | Record<string, { checked: boolean; duration: number }>
      | ((
          prev: Record<string, { checked: boolean; duration: number }>
        ) => Record<string, { checked: boolean; duration: number }>)
  ) => void
}) {
  return (
    <div className="space-y-3 rounded-xl border border-line bg-subtle/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold tracking-wider text-fg-soft uppercase">
          {type === 'SERVICE_RENEW' ? 'Chọn gói cần gia hạn' : 'Chọn gói cần xử lý hủy'}
        </h3>
        {type === 'SERVICE_CANCEL' && (
          <select
            value={cancelAction}
            onChange={(e) => {
              onCancelActionChange(e.target.value as 'CANCEL' | 'UNDO_CANCEL')
              onItemSelectionsChange({})
            }}
            className="field w-auto px-2.5 py-1 text-xs"
          >
            <option value="CANCEL">Yêu cầu hủy gói</option>
            <option value="UNDO_CANCEL">Rút yêu cầu hủy gói</option>
          </select>
        )}
      </div>

      {eligibleProjectItems.length === 0 ? (
        <p className="text-xs text-fg-muted">Không có gói dịch vụ phù hợp trong dự án này.</p>
      ) : (
        <div className="space-y-2">
          {eligibleProjectItems.map((item) => {
            if (!item._id) return null
            const sel = itemSelections[item._id] ?? { checked: false, duration: 1 }
            return (
              <div
                key={item._id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs"
              >
                <label className="flex cursor-pointer items-center gap-2 font-medium text-fg">
                  <input
                    type="checkbox"
                    checked={sel.checked}
                    onChange={(e) =>
                      onItemSelectionsChange((prev) => ({
                        ...prev,
                        [item._id!]: { ...sel, checked: e.target.checked },
                      }))
                    }
                  />
                  <span>{item.packageName}</span>
                </label>
                {type === 'SERVICE_RENEW' && sel.checked && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={120}
                      value={sel.duration}
                      onChange={(e) =>
                        onItemSelectionsChange((prev) => ({
                          ...prev,
                          [item._id!]: {
                            ...sel,
                            duration: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                          },
                        }))
                      }
                      className="field w-16 px-2 py-1"
                    />
                    <span className="text-fg-muted">{periodLabel(item.durationUnit)}</span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
