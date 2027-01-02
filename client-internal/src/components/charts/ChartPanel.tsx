import type { ReactNode } from 'react'

export function ChartPanel({
  title,
  description,
  action,
  className = '',
  children,
}: {
  title: string
  description?: string
  // Điều khiển đặt bên phải tiêu đề (ví dụ dropdown "Nhóm theo")
  action?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section className={`surface flex h-full min-w-0 flex-col p-5 ${className}`}>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-fg">{title}</h2>
          {description && <p className="mt-1 text-xs text-fg-muted">{description}</p>}
        </div>
        {action}
      </header>
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </section>
  )
}
