import type { ReactNode } from 'react'

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="surface p-8 text-center text-sm text-mist-400">{children}</div>
}