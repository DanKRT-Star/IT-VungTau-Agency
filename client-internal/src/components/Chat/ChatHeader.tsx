import { ShieldAlert } from 'lucide-react'
import type { StaffConversationItem } from '../../types/chat'
import { getRoleLabel } from '../../utils/roleLabel'

type Props = {
  conversation: StaffConversationItem
}

export function ChatHeader({ conversation }: Props) {
  const { customer, supportStaff } = conversation

  return (
    <header className="flex items-center gap-2 border-b border-primary/25 bg-primary/12 px-4 py-3 md:px-5">
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-sm font-semibold text-fg">{customer.fullName}</h2>
        {supportStaff.length > 0 && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-muted">
            {supportStaff.map((s) => (
              <span
                key={s._id}
                className="rounded-full border border-primary/20 bg-surface/90 px-2 py-0.5 text-[11px] text-fg-soft"
              >
                {getRoleLabel(s.role)}: {s.displayName}
              </span>
            ))}
          </div>
        )}
      </div>

      {!customer.portalEnabled && (
        <span
          title="Khách chưa mở cổng portal"
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-warning/30 bg-warning/10 px-2.5 py-0.5 text-[11px] font-medium text-warning"
        >
          <ShieldAlert className="size-3.5" aria-hidden />
          <span className="sm:hidden">Chưa có portal</span>
          <span className="hidden sm:inline">Khách chưa mở cổng portal</span>
        </span>
      )}
    </header>
  )
}