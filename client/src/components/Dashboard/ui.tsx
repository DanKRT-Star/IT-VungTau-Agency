import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { CountUp, Reveal } from './animation'
import { pct } from './helpers'

export function Kpi({
  label,
  value,
  format,
  hint,
  icon: Icon,
  iconGradient,
  delay = 0,
}: {
  label: string
  value: number | null | undefined
  format: (n: number) => string
  hint?: string
  icon: LucideIcon
  iconGradient: string
  delay?: number
}) {
  return (
    <Reveal delay={delay} className="h-full">
      <div className="surface h-full p-4 text-mist-100">
        <div className="flex items-start gap-3">
          <div
            className={`flex size-11 shrink-0 items-center justify-center rounded-xl bg-linear-to-br ${iconGradient}`}
          >
            <Icon aria-hidden="true" className="size-5 text-white" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-mist-100">{label}</div>
            <div className="mt-1.5 text-2xl font-semibold tracking-tight text-mist-100 tabular-nums">
              <CountUp value={value} format={format} />
            </div>
            {hint && <div className="mt-1.5 text-[11px] leading-relaxed text-mist-300">{hint}</div>}
          </div>
        </div>
      </div>
    </Reveal>
  )
}

export function Card({
  title,
  children,
  className = '',
  delay = 0,
}: {
  title: string
  children: ReactNode
  className?: string
  delay?: number
}) {
  return (
    <Reveal delay={delay} className={className}>
      <section className="card-hover-frame h-full rounded-2xl border border-ink-700 bg-ink-800/80 p-5">
        <h2 className="mb-4 text-sm font-semibold text-mist-100">{title}</h2>
        {children}
      </section>
    </Reveal>
  )
}

export function Empty({ text = 'Chưa có dữ liệu trong kỳ này.' }: { text?: string }) {
  return <p className="py-6 text-center text-xs text-mist-400">{text}</p>
}

export function Churn({ value }: { value: number | null | undefined }) {
  if ((value ?? 0) >= 30) {
    return (
      <span className="rounded-full border border-danger-strong bg-danger-strong px-2 py-0.5 font-semibold text-white">
        {pct(value)}
      </span>
    )
  }
  return <>{pct(value)}</>
}

export function DashboardSkeleton() {
  return (
    <div className="space-y-3" role="status" aria-label="Đang tải số liệu">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="shimmer col-span-2 h-44 rounded-2xl" />
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="shimmer h-24 rounded-xl" />
        ))}
      </div>
      <div className="shimmer h-64 rounded-2xl" />
    </div>
  )
}
