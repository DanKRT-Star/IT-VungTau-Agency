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
            <dt className="text-mist-400">Thời gian</dt>
            <dd className="mt-1 font-medium text-mist-100">
              {new Date(log.occurredAt).toLocaleString('vi-VN')}
            </dd>
          </div>
          <div>
            <dt className="text-mist-400">Người thực hiện</dt>
            <dd className="mt-1 font-medium text-mist-100">{actorName}</dd>
          </div>
          <div>
            <dt className="text-mist-400">Đối tượng</dt>
            <dd className="mt-1 font-medium text-mist-100">
              {targetLabel}: {targetName}
            </dd>
            {log.targetId && (
              <dd className="mt-1 break-all font-mono text-xs text-mist-400">
                ID: {log.targetId}
              </dd>
            )}
          </div>
          <div>
            <dt className="text-mist-400">Kết quả</dt>
            <dd
              className={
                log.outcome === 'success'
                  ? 'mt-1 font-medium text-profit'
                  : 'mt-1 font-medium text-danger'
              }
            >
              {log.outcome === 'success' ? 'Thành công' : 'Thất bại'}
            </dd>
          </div>
        </dl>

        {log.summary && (
          <div>
            <h3 className="text-sm font-medium text-mist-300">Mô tả</h3>
            <p className="mt-1 rounded-lg bg-ink-900/60 p-3 text-sm text-mist-300">
              {log.summary}
            </p>
          </div>
        )}

        <div>
          <h3 className="text-sm font-medium text-mist-300">Thay đổi / Chi tiết</h3>
          {changes.length > 0 ? (
            <ul className="mt-2 space-y-2">
              {changes.map((change, index) => (
                <li
                  key={`${log._id}-detail-${index}`}
                  className="rounded-lg border border-ink-700 bg-ink-900/60 p-3 text-sm text-mist-300"
                >
                  {change}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 rounded-lg bg-ink-900/60 p-3 text-sm text-mist-400">
              Nhật ký này không có thông tin thay đổi chi tiết.
            </p>
          )}
        </div>

        {log.reason && (
          <div>
            <h3 className="text-sm font-medium text-mist-300">Lý do</h3>
            <p className="mt-1 rounded-lg bg-ink-900/60 p-3 text-sm text-mist-300">
              {log.reason}
            </p>
          </div>
        )}

        {(log.request?.ip || log.request?.userAgent) && (
          <div>
            <h3 className="text-sm font-medium text-mist-300">Thông tin yêu cầu</h3>
            <dl className="mt-2 grid gap-3 rounded-lg bg-ink-900/60 p-3 text-sm sm:grid-cols-2">
              {log.request.ip && (
                <div>
                  <dt className="text-mist-400">Địa chỉ IP</dt>
                  <dd className="break-all text-mist-100">{log.request.ip}</dd>
                </div>
              )}
              {log.request.userAgent && (
                <div>
                  <dt className="text-mist-400">Trình duyệt</dt>
                  <dd className="break-all text-mist-100">{log.request.userAgent}</dd>
                </div>
              )}
            </dl>
          </div>
        )}
      </div>
    </FormModal>
  )
}