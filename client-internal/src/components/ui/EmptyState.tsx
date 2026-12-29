import type { ReactNode } from 'react'
import { Inbox } from 'lucide-react'

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="surface flex flex-col items-center gap-3 border-dashed px-6 py-10 text-center text-sm text-fg-muted">
      <span className="rounded-full bg-primary/10 p-3 text-primary">
        <Inbox className="size-5" aria-hidden />
      </span>
      <div>{children}</div>
    </div>
  )
}
