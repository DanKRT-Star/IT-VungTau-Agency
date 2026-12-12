import type { ReactNode } from 'react'

export function ChartPanel({
  title,
  description,
  action,
  children,
}: {
  title: string
  description?: string
  // Điều khiển đặt bên phải tiêu đề (ví dụ dropdown "Nhóm theo")
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="surface min-w-0 p-5">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-mist-100">{title}</h2>
          {description && <p className="mt-1 text-xs text-mist-400">{description}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  )
}
