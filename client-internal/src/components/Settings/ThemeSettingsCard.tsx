import { Check, Image as ImageIcon, Moon, Sparkles, Sun } from 'lucide-react'
import { useTheme } from '../../hooks/useTheme'
import type { Theme } from '../../utils/theme'

const THEME_OPTIONS: {
  id: Theme
  label: string
  description: string
  icon: typeof Sun
}[] = [
  {
    id: 'light',
    label: 'Sáng',
    description: 'Nền sáng rõ nét',
    icon: Sun,
  },
  {
    id: 'dark',
    label: 'Tối',
    description: 'Dịu mắt khi làm đêm',
    icon: Moon,
  },
  {
    id: 'glass',
    label: 'Glassmorphism',
    description: 'Khung kính mờ trong suốt',
    icon: Sparkles,
  },
]

export function ThemeSettingsCard() {
  const { theme, setTheme, glassBackgroundId, setGlassBackground, glassBackgrounds } = useTheme()
  const assetCount = glassBackgrounds.filter((bg) => bg.kind === 'asset').length

  return (
    <section className="surface space-y-4 p-5">
      <div>
        <h2 className="text-base font-semibold text-fg">Giao diện & Hình nền</h2>
        <p className="mt-1 text-sm text-fg-muted">
          Chọn chế độ hiển thị cho thiết bị này. Chế độ Glassmorphism cho phép chọn hình nền có sẵn
          hoặc ảnh đặt trong thư mục assets.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Chế độ giao diện">
        {THEME_OPTIONS.map((option) => {
          const Icon = option.icon
          const active = theme === option.id
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setTheme(option.id)}
              className={`group flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                active
                  ? 'border-primary bg-primary/10 ring-1 ring-primary/35'
                  : 'border-line bg-subtle/40 hover:border-line-strong hover:bg-hover'
              }`}
            >
              <span
                className={`mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border ${
                  active
                    ? 'border-primary/40 bg-primary text-on-solid'
                    : 'border-line bg-surface text-fg-soft group-hover:text-fg'
                }`}
              >
                <Icon className="size-4" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-fg">{option.label}</span>
                  {active && <Check className="size-4 shrink-0 text-primary" aria-hidden />}
                </span>
                <span className="mt-0.5 block text-xs text-fg-muted">{option.description}</span>
              </span>
            </button>
          )
        })}
      </div>

      <div className="space-y-2.5 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-fg-soft">
            <ImageIcon className="size-3.5 text-fg-muted" aria-hidden />
            <span>Hình nền Glassmorphism</span>
          </div>
          <span className="text-[11px] text-fg-muted">
            {assetCount > 0
              ? `Đang có ${assetCount} ảnh tùy chỉnh từ assets/backgrounds/`
              : 'Thả ảnh vào src/assets/backgrounds/ để tự động thêm'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {glassBackgrounds.map((bg) => {
            const selected = theme === 'glass' && glassBackgroundId === bg.id
            const isDefaultForGlass = glassBackgroundId === bg.id
            return (
              <button
                key={bg.id}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  setGlassBackground(bg.id)
                  if (theme !== 'glass') setTheme('glass')
                }}
                className={`group relative overflow-hidden rounded-xl border text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  selected
                    ? 'border-primary ring-2 ring-primary/40'
                    : isDefaultForGlass
                      ? 'border-line-strong'
                      : 'border-line hover:border-line-strong'
                }`}
              >
                <div
                  className="relative h-20 w-full bg-cover bg-center transition-transform duration-300 group-hover:scale-105"
                  style={{ backgroundImage: bg.cssValue }}
                >
                  <div className="absolute inset-0 flex items-center justify-center bg-black/15 p-2">
                    <div className="h-8 w-full rounded-lg border border-white/25 bg-black/25 backdrop-blur-xs" />
                  </div>
                  {selected && (
                    <span className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-primary text-on-solid shadow-xs">
                      <Check className="size-3" aria-hidden />
                    </span>
                  )}
                </div>
                <div className="truncate bg-surface/80 px-2.5 py-1.5 text-xs font-medium text-fg">
                  {bg.label}
                </div>
              </button>
            )
          })}
        </div>
      </div>
    </section>
  )
}
