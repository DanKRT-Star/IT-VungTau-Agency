import { Lock, ShieldAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { TicketItem } from '../../types/ticket'

interface Props {
  ticket: TicketItem
  isAdmin: boolean
  overrideTicket: boolean
  overrideReason: string
  onToggleOverride: (next: boolean) => void
  onChangeReason: (reason: string) => void
  lockedFieldsNote?: string
}

export function TicketOverrideControl({
  ticket,
  isAdmin,
  overrideTicket,
  overrideReason,
  onToggleOverride,
  onChangeReason,
  lockedFieldsNote = 'gói dịch vụ, thời lượng và phí đã duyệt',
}: Props) {
  if (!isAdmin) {
    return (
      <div className="flex items-start gap-2.5 rounded-xl border border-success/30 bg-success/10 px-3.5 py-2.5 text-xs text-fg-soft">
        <Lock className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
        <div>
          Đã tự điền và khóa {lockedFieldsNote} theo ticket{' '}
          <strong className="font-semibold text-fg">{ticket.ticketNumber}</strong>. Bạn vẫn có thể
          điều chỉnh các trường vận hành (ngày bắt đầu, chi phí làm web, ghi chú…). Cần đổi phạm vi
          đã duyệt?{' '}
          <Link to={`/tickets/${ticket._id}`} className="font-semibold text-success underline">
            Mở ticket để xử lý lại
          </Link>
          .
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-2.5 rounded-xl border border-warning/40 bg-warning/10 p-3.5 text-xs">
      <div className="flex items-start gap-2 text-fg-soft">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
        <div className="flex-1 space-y-1">
          <p>
            Đã tự điền theo ticket{' '}
            <strong className="font-semibold text-fg">{ticket.ticketNumber}</strong> ({lockedFieldsNote}
            ).
          </p>
          <label className="flex cursor-pointer items-center gap-2 font-medium text-fg">
            <input
              type="checkbox"
              checked={overrideTicket}
              onChange={(e) => onToggleOverride(e.target.checked)}
              className="size-4 accent-warning"
            />
            Ghi đè thông tin đã duyệt (chỉ Admin)
          </label>
        </div>
      </div>

      {overrideTicket && (
        <div className="space-y-1">
          <label htmlFor={`override-reason-${ticket._id}`} className="label mb-0 text-xs">
            Lý do ghi đè (bắt buộc) *
          </label>
          <input
            id={`override-reason-${ticket._id}`}
            required
            maxLength={500}
            value={overrideReason}
            onChange={(e) => onChangeReason(e.target.value)}
            placeholder="VD: Khách thống nhất điều chỉnh thời lượng/giá trước khi triển khai..."
            className="field text-xs"
          />
          <p className="text-[11px] text-fg-muted">
            Chênh lệch giữa ticket đã duyệt và dữ liệu thực thi sẽ được lưu tự động vào ghi chú nội
            bộ của ticket và nhật ký kiểm tra (không lộ sang phía khách).
          </p>
        </div>
      )}
    </div>
  )
}
