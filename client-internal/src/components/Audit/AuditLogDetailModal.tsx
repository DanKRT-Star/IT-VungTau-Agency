import type { AuditLog } from '../../types/auditLog'
import { FormModal } from '../ui/FormModal'

interface AuditLogDetailModalProps {
  log: AuditLog
  actionLabel: string
  actorName: string
  targetLabel: string
  targetName: string
  changes: string[]
  onClose: () => void
}

export function AuditLogDetailModal({
  log,
  actionLabel,
  actorName,
  targetLabel,
  targetName,
  changes,
  onClose,
}: AuditLogDetailModalProps) {
  return (
    <FormModal
      title="Chi tiết nhật ký"
      description={actionLabel}
      onClose={onClose}
      maxWidth="max-w-3xl"
      closeOnBackdrop
    >
      <div className="space-y-5">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-fg-muted">Thời gian</dt>
            <dd className="mt-1 font-medium text-fg">
              {new Date(log.occurredAt).toLocaleString('vi-VN')}
            </dd>
          </div>
          <div>
            <dt className="text-fg-muted">Người thực hiện</dt>
            <dd className="mt-1 font-medium text-fg">{actorName}</dd>
          </div>
          <div>
            <dt className="text-fg-muted">Đối tượng</dt>
            <dd className="mt-1 font-medium text-fg">
              {targetLabel}: {targetName}
            </dd>
            {log.targetId && (
              <dd className="mt-1 break-all font-mono text-xs text-fg-muted">
                ID: {log.targetId}
              </dd>
            )}
          </div>
          <div>
            <dt className="text-fg-muted">Kết quả</dt>
            <dd
              className={
                log.outcome === 'success'
                  ? 'mt-1 font-medium text-success'
                  : 'mt-1 font-medium text-danger'
              }
            >
              {log.outcome === 'success' ? 'Thành công' : 'Thất bại'}
            </dd>
          </div>
        </dl>

        {log.summary && (
          <div>
            <h3 className="text-sm font-medium text-fg-soft">Mô tả</h3>
            <p className="mt-1 rounded-lg bg-subtle/60 p-3 text-sm text-fg-soft">
              {log.summary}
            </p>
          </div>
        )}

        <div>
          <h3 className="text-sm font-medium text-fg-soft">Thay đổi / Chi tiết</h3>
          {changes.length > 0 ? (
            <ul className="mt-2 space-y-2">
              {changes.map((change, index) => (
                <li
                  key={`${log._id}-detail-${index}`}
                  className="rounded-lg border border-line bg-subtle/60 p-3 text-sm text-fg-soft"
                >
                  {change}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 rounded-lg bg-subtle/60 p-3 text-sm text-fg-muted">
              Nhật ký này không có thông tin thay đổi chi tiết.
            </p>
          )}
        </div>

        {log.reason && (
          <div>
            <h3 className="text-sm font-medium text-fg-soft">Lý do</h3>
            <p className="mt-1 rounded-lg bg-subtle/60 p-3 text-sm text-fg-soft">
              {log.reason}
            </p>
          </div>
        )}

        {(log.request?.ip || log.request?.userAgent) && (
          <div>
            <h3 className="text-sm font-medium text-fg-soft">Thông tin yêu cầu</h3>
            <dl className="mt-2 grid gap-3 rounded-lg bg-subtle/60 p-3 text-sm sm:grid-cols-2">
              {log.request.ip && (
                <div>
                  <dt className="text-fg-muted">Địa chỉ IP</dt>
                  <dd className="break-all text-fg">{log.request.ip}</dd>
                </div>
              )}
              {log.request.userAgent && (
                <div>
                  <dt className="text-fg-muted">Trình duyệt</dt>
                  <dd className="break-all text-fg">{log.request.userAgent}</dd>
                </div>
              )}
            </dl>
          </div>
        )}
      </div>
    </FormModal>
  )
}