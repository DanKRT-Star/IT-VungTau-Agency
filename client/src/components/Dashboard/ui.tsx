import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { CountUp, Reveal } from './animation'
import { compact, pct, vndFmt } from './helpers'

// Số chạy với 2 dạng hiển thị: đầy đủ trên màn hình rộng, rút gọn trên điện thoại.
// Không truyền mobileFormat thì dùng chung một dạng.
export function ResponsiveCountUp({
  value,
  format,
  mobileFormat,
}: {
  value: number | null | undefined
  format: (n: number) => string
  mobileFormat?: (n: number) => string
}) {
  if (!mobileFormat) return <CountUp value={value} format={format} />
  return (
    <>
      <span className="sm:hidden">
        <CountUp value={value} format={mobileFormat} />
      </span>
      <span className="hidden sm:inline">
        <CountUp value={value} format={format} />
      </span>
    </>
  )
}

// Số tiền: 1.250.000.000 ₫ trên màn hình rộng, 1,25 tỷ / 45 tr trên điện thoại
export function Money({ value }: { value: number | null | undefined }) {
  return <ResponsiveCountUp value={value} format={vndFmt} mobileFormat={compact} />
}

export function Kpi({
  label,
  value,
  format,
  mobileFormat,
  hint,
  icon: Icon,
  iconGradient,
  delay = 0,
}: {
  label: string
  value: number | null | undefined
  format: (n: number) => string
  /** Dạng rút gọn cho điện thoại (vd compact cho số tiền) */
  mobileFormat?: (n: number) => string
  hint?: string
  icon: LucideIcon
  iconGradient: string
  delay?: number
}) {
  return (
    <Reveal delay={delay} className="h-full">
      <div className="surface h-full p-3.5 text-mist-100 sm:p-4">
        {/* Điện thoại: icon nằm trên, số liệu bên dưới; từ sm trở lên: icon nằm trái */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:gap-3">
          <div
            className={`flex size-9 shrink-0 items-center justify-center rounded-lg bg-linear-to-br sm:size-11 sm:rounded-xl ${iconGradient}`}
          >
            <Icon aria-hidden="true" className="size-4 text-white sm:size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-mist-100">{label}</div>
            <div className="mt-1 text-xl font-semibold tracking-tight wrap-break-word text-mist-100 tabular-nums sm:mt-1.5 sm:text-2xl">
              <ResponsiveCountUp value={value} format={format} mobileFormat={mobileFormat} />
            </div>
            {hint && (
              <div className="mt-1 text-[11px] leading-relaxed text-mist-300 sm:mt-1.5">{hint}</div>
            )}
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
      <section className="card-hover-frame h-full min-w-0 rounded-2xl border border-ink-700 bg-ink-800/80 p-4 sm:p-5">
        <h2 className="mb-3 text-sm font-semibold text-mist-100 sm:mb-4">{title}</h2>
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
        <div className="shimmer col-span-2 h-36 rounded-2xl sm:h-44" />
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="shimmer h-28 rounded-xl sm:h-24" />
        ))}
      </div>
      <div className="shimmer h-64 rounded-2xl" />
    </div>
  )
}