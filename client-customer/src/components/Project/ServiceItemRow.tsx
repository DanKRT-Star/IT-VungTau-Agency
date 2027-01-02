import { ChevronDown, ChevronUp } from 'lucide-react'
import { useState } from 'react'
import type { PortalProject, PortalServiceItem } from '../../types/portal'
import type { ServiceTicketRequestType } from '../Ticket/ServiceTicketRequestModal'
import { formatDate, formatVND, getRemainingDaysMeta, unitLabel } from '../../utils/format'
import { ITEM_STATUS_META } from './projectMeta'
import { StatusPill } from './StatusPill'

export function ServiceItemRow({
  item,
  projectStatus,
  nowMs,
  onRequestAction,
}: {
  item: PortalServiceItem
  projectStatus: PortalProject['status']
  nowMs: number
  onRequestAction: (
    type: ServiceTicketRequestType,
    itemId: string,
    cancelAction?: 'CANCEL' | 'UNDO_CANCEL'
  ) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const statusMeta = ITEM_STATUS_META[item.status] ?? ITEM_STATUS_META.ACTIVE
  const isPendingPayment = item.status === 'PENDING_PAYMENT'
  const remaining =
    item.status === 'CANCELLED' || isPendingPayment
      ? null
      : getRemainingDaysMeta(item.endDate, nowMs)
  const hasRenewals = item.renewals.length > 0
  const showCatalogPrice =
    item.renewalPricing.sellingPrice !== item.sellingPrice ||
    item.renewalPricing.vatRate !== item.vatRate

  return (
    <div className="rounded-xl border border-line bg-subtle/40 p-4">
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-fg">{item.packageName}</h3>
            {item.service && (
              <span className="rounded-md border border-line bg-surface px-2 py-0.5 text-xs text-fg-muted">
                {item.service.name}
              </span>
            )}
            <StatusPill label={statusMeta.label} className={statusMeta.className} />
            {item.cancelAtEnd && item.status !== 'CANCELLED' && (
              <StatusPill
                label="Sẽ hủy khi hết kỳ"
                className="border-warning/30 bg-warning/10 text-warning"
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-fg-soft">
            <span>
              Chu kỳ:{' '}
              <strong className="text-fg">
                {item.duration} {unitLabel(item.durationUnit)}
              </strong>
            </span>
            <span>
              Hiệu lực:{' '}
              {isPendingPayment ? (
                <strong className="text-warning">Dự kiến kích hoạt sau khi thanh toán</strong>
              ) : (
                <strong className="text-fg">
                  {formatDate(item.startDate)} → {formatDate(item.endDate)}
                </strong>
              )}
            </span>
            {remaining && <span className={remaining.className}>{remaining.label}</span>}
          </div>

          {item.cancelAtEnd && item.cancelReason && (
            <p className="text-xs text-warning">Lý do yêu cầu hủy: {item.cancelReason}</p>
          )}
          {item.status !== 'CANCELLED' &&
            !isPendingPayment &&
            projectStatus !== 'CANCELLED' &&
            projectStatus !== 'DRAFT' && (
              <div className="flex flex-wrap gap-2 pt-1.5">
                <button
                  type="button"
                  onClick={() => onRequestAction('SERVICE_RENEW', item._id)}
                  className="btn btn-ghost px-2.5 py-1 text-xs"
                >
                  Yêu cầu gia hạn
                </button>
                {item.cancelAtEnd && ['ACTIVE', 'EXPIRING_SOON'].includes(item.status) ? (
                  <button
                    type="button"
                    onClick={() => onRequestAction('SERVICE_CANCEL', item._id, 'UNDO_CANCEL')}
                    className="btn btn-ghost px-2.5 py-1 text-xs"
                  >
                    Rút yêu cầu hủy
                  </button>
                ) : !item.cancelAtEnd ? (
                  <button
                    type="button"
                    onClick={() => onRequestAction('SERVICE_CANCEL', item._id, 'CANCEL')}
                    className="btn btn-ghost px-2.5 py-1 text-xs text-danger"
                  >
                    Yêu cầu hủy
                  </button>
                ) : null}
              </div>
            )}
        </div>

        <div className="shrink-0 text-left md:text-right">
          <div className="text-sm font-semibold text-fg tabular-nums">
            {formatVND(item.sellingPrice)}
            <span className="text-xs font-normal text-fg-muted">
              /{unitLabel(item.durationUnit)}
            </span>
          </div>
          <div className="text-xs text-fg-muted tabular-nums">VAT {item.vatRate}%</div>
          {showCatalogPrice && (
            <div className="mt-0.5 text-xs text-fg-soft tabular-nums">
              Giá gia hạn hiện tại: {formatVND(item.renewalPricing.sellingPrice)} (VAT{' '}
              {item.renewalPricing.vatRate}%)
            </div>
          )}
        </div>
      </div>

      {hasRenewals && (
        <div className="mt-3 border-t border-line pt-2.5">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
            <span>Lịch sử gia hạn ({item.renewals.length} lần)</span>
          </button>

          {expanded && (
            <div className="mt-2 space-y-1.5">
              {item.renewals.map((ren) => (
                <div
                  key={ren._id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-fg-soft"
                >
                  <span>
                    Gia hạn{' '}
                    <strong className="text-fg">
                      {ren.duration} {unitLabel(ren.durationUnit)}
                    </strong>{' '}
                    · Ngày {formatDate(ren.renewedAt)}
                    {ren.newEndDate ? ` (hạn mới ${formatDate(ren.newEndDate)})` : ''}
                  </span>
                  <span className="font-medium text-fg tabular-nums">
                    {formatVND(ren.sellingPrice)}/{unitLabel(ren.durationUnit)} (VAT {ren.vatRate}%)
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
