import { Check, Image as ImageIcon, Moon, Sun, Sunrise, Sunset } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useAuthStore } from '../../stores/useAuthStore'
import { getRoleLabel } from '../../utils/roleLabel'
import { GLASS_BACKGROUNDS, type GlassBackgroundOption } from '../../utils/theme'
import { Reveal } from './animation'

const GREETING_BG_STORAGE_KEY = 'it-vungtau-greeting-bg'
const PREFERRED_DEFAULT_BG_ID = 'asset:background1.jpg'

const getDefaultBgOption = (): GlassBackgroundOption =>
  GLASS_BACKGROUNDS.find((item) => item.id === PREFERRED_DEFAULT_BG_ID) ?? GLASS_BACKGROUNDS[0]

const getSavedGreetingBg = (): GlassBackgroundOption => {
  try {
    const saved = window.localStorage.getItem(GREETING_BG_STORAGE_KEY)
    return GLASS_BACKGROUNDS.find((item) => item.id === saved) ?? getDefaultBgOption()
  } catch {
    return getDefaultBgOption()
  }
}

const saveGreetingBg = (id: string) => {
  try {
    window.localStorage.setItem(GREETING_BG_STORAGE_KEY, id)
  } catch {
    // Bỏ qua nếu trình duyệt chặn localStorage; vẫn áp dụng cho phiên hiện tại
  }
}

const getGreetingInfo = (now: Date) => {
  const hour = now.getHours()
  const formattedDate = now.toLocaleDateString('vi-VN', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
  const capitalizedDate = formattedDate.charAt(0).toUpperCase() + formattedDate.slice(1)

  if (hour >= 5 && hour < 11) {
    return {
      text: 'Chào buổi sáng',
      wish: 'Chúc bạn một buổi sáng làm việc tràn đầy năng lượng!',
      icon: Sunrise,
      date: capitalizedDate,
    }
  }
  if (hour >= 11 && hour < 14) {
    return {
      text: 'Chào buổi trưa',
      wish: 'Chúc bạn buổi trưa nhiều niềm vui và hiệu quả!',
      icon: Sun,
      date: capitalizedDate,
    }
  }
  if (hour >= 14 && hour < 18) {
    return {
      text: 'Chào buổi chiều',
      wish: 'Chúc bạn buổi chiều xử lý công việc thật thuận lợi!',
      icon: Sunset,
      date: capitalizedDate,
    }
  }
  return {
    text: 'Chào buổi tối',
    wish: 'Chúc bạn buổi tối làm việc thoải mái và hiệu quả!',
    icon: Moon,
    date: capitalizedDate,
  }
}

export function GreetingCard({
  subtitle,
  actions,
  footer,
}: {
  subtitle?: string
  actions?: ReactNode
  footer?: ReactNode
}) {
  const user = useAuthStore((s) => s.user)
  const [greeting] = useState(() => getGreetingInfo(new Date()))
  const [bgOption, setBgOption] = useState<GlassBackgroundOption>(() => getSavedGreetingBg())
  const [pickerOpen, setPickerOpen] = useState(false)
  const pickerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!pickerOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(event.target as Node)) {
        setPickerOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPickerOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [pickerOpen])

  const handleSelectBg = (option: GlassBackgroundOption) => {
    setBgOption(option)
    saveGreetingBg(option.id)
    setPickerOpen(false)
  }

  const Icon = greeting.icon
  const displayName = user?.displayName || user?.username || 'bạn'

  return (
    <Reveal className={`relative min-w-0 ${pickerOpen ? 'z-30' : 'z-10'}`}>
      <div className="relative rounded-2xl border border-line/80 shadow-md dark:border-white/15">
        {/* Lớp nền ảnh / gradient (bo góc riêng để không cắt popover chọn ảnh) */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-cover bg-position-[center_32%] bg-no-repeat transition-all duration-300"
            style={{ backgroundImage: bgOption.cssValue }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-linear-to-r from-black/82 via-black/58 to-black/32"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-linear-to-t from-black/45 via-transparent to-black/15"
          />
        </div>

        {/* Phần lời chào chính */}
        <div className="relative flex flex-col gap-4 px-5 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-7">
          <div className="flex min-w-0 items-center gap-4 pr-10 sm:pr-0">
            <div
              aria-hidden="true"
              className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-amber-300/40 bg-amber-300/20 text-amber-300 shadow-sm backdrop-blur-md sm:size-14"
            >
              <Icon className="size-6 sm:size-7" />
            </div>
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <p className="text-lg font-medium tracking-tight text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.45)] wrap-break-word sm:text-2xl">
                  <span>{greeting.text}, </span>
                  <span className="font-bold text-amber-300 sm:text-[26px]">{displayName}</span>
                </p>
                {user?.role && (
                  <span className="inline-flex items-center rounded-full border border-white/30 bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-white backdrop-blur-sm">
                    {getRoleLabel(user.role)}
                  </span>
                )}
              </div>
              <p className="text-xs text-white/85 drop-shadow-[0_1px_4px_rgba(0,0,0,0.4)] sm:text-[13px]">
                {greeting.date} · {subtitle ?? greeting.wish}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
            {actions && (
              <div className="flex flex-wrap gap-2 [&_a]:border-white/25 [&_a]:bg-white/14 [&_a]:text-white [&_a]:backdrop-blur-md [&_a:hover]:border-white/40 [&_a:hover]:bg-white/24 [&_a:hover]:text-white">
                {actions}
              </div>
            )}

            {/* Nút chọn ảnh nền banner */}
            <div ref={pickerRef} className="max-sm:absolute max-sm:top-4 max-sm:right-4 sm:relative">
              <button
                type="button"
                aria-expanded={pickerOpen}
                aria-haspopup="dialog"
                aria-label="Đổi ảnh nền lời chào"
                onClick={() => setPickerOpen((open) => !open)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-black/35 px-2.5 py-1.5 text-xs font-medium text-white/90 backdrop-blur-md transition-colors hover:border-amber-300/70 hover:bg-black/55 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
              >
                <ImageIcon className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Đổi nền</span>
              </button>

              {pickerOpen && (
                <div
                  role="dialog"
                  aria-label="Chọn ảnh nền lời chào"
                  className="modal-panel absolute top-full right-0 z-30 mt-2 w-72 rounded-2xl border p-3.5 shadow-xl sm:w-80"
                >
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-fg">Chọn nền thẻ lời chào</p>
                    <span className="text-[11px] text-fg-muted tabular-nums">
                      {GLASS_BACKGROUNDS.length} lựa chọn
                    </span>
                  </div>

                  <div className="grid max-h-60 grid-cols-3 gap-2 overflow-y-auto pr-0.5">
                    {GLASS_BACKGROUNDS.map((option, index) => {
                      const active = option.id === bgOption.id
                      const assetLabel =
                        option.kind === 'asset' ? `Ảnh ${index + 1}` : option.label
                      return (
                        <button
                          key={option.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => handleSelectBg(option)}
                          className={`group relative flex flex-col overflow-hidden rounded-xl border text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                            active
                              ? 'border-amber-400 ring-2 ring-amber-400/50'
                              : 'border-line hover:border-line-strong'
                          }`}
                        >
                          <div
                            className="h-14 w-full bg-cover bg-center bg-no-repeat transition-transform duration-200 group-hover:scale-105"
                            style={{ backgroundImage: option.cssValue }}
                          />
                          {active && (
                            <span
                              aria-hidden="true"
                              className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-amber-300 text-zinc-950 shadow-xs"
                            >
                              <Check className="size-3" strokeWidth={2.6} />
                            </span>
                          )}
                          <span className="truncate bg-surface/90 px-1.5 py-1 text-[10px] font-medium text-fg-soft">
                            {assetLabel}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer (tiêu đề thống kê & bộ lọc ngày trên bản Admin) */}
        {footer && (
          <div className="relative rounded-b-2xl border-t border-white/15 bg-black/32 px-5 py-4 backdrop-blur-md sm:px-6">
            {footer}
          </div>
        )}
      </div>
    </Reveal>
  )
}
