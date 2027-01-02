import { Loader2 } from 'lucide-react'

type LoadingVariant = 'screen' | 'card' | 'inline'

export function LoadingState({
  label = 'Đang tải...',
  variant = 'card',
  className = '',
}: {
  label?: string
  variant?: LoadingVariant
  className?: string
}) {
  if (variant === 'inline') {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`flex items-center justify-center gap-2 py-4 text-xs text-fg-muted ${className}`}
      >
        <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-hidden="true" />
        <span>{label}</span>
      </div>
    )
  }

  if (variant === 'screen') {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`flex min-h-dvh flex-col items-center justify-center gap-4 bg-canvas px-6 text-center ${className}`}
      >
        <div className="relative flex size-14 items-center justify-center">
          <span
            aria-hidden="true"
            className="absolute inset-0 animate-ping rounded-full bg-primary/15"
          />
          <span className="relative flex size-12 items-center justify-center rounded-2xl border border-line bg-surface shadow-sm">
            <Loader2 className="size-6 animate-spin text-primary" aria-hidden="true" />
          </span>
        </div>
        <div className="space-y-1">
          <p className="text-sm font-medium text-fg">{label}</p>
          <p className="text-xs text-fg-muted">Vui lòng chờ trong giây lát</p>
        </div>
      </div>
    )
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`surface flex flex-col items-center justify-center gap-3 p-8 text-center ${className}`}
    >
      <span className="flex size-10 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
        <Loader2 className="size-5 animate-spin" aria-hidden="true" />
      </span>
      <p className="text-sm text-fg-muted">{label}</p>
    </div>
  )
}
