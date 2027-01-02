export type Theme = 'dark' | 'light' | 'glass'

export interface GlassBackgroundOption {
  id: string
  label: string
  kind: 'preset' | 'asset'
  cssValue: string
}

const THEME_STORAGE_KEY = 'it-vungtau-theme'
const GLASS_BG_STORAGE_KEY = 'it-vungtau-glass-bg'
const THEME_CHANGE_EVENT = 'it-vungtau-theme-change'

const ASSET_MODULES = import.meta.glob<string>(
  '../assets/backgrounds/*.{png,jpg,jpeg,webp,avif,svg}',
  { eager: true, import: 'default' }
)

const formatAssetLabel = (path: string): string => {
  const filename = path.split('/').pop() ?? path
  const stem = filename.replace(/\.[^.]+$/, '')
  return stem.replace(/[-_]+/g, ' ').trim() || filename
}

const toSafeCssUrl = (url: string): string =>
  `url("${url.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}")`

export const PRESET_GLASS_BACKGROUNDS: GlassBackgroundOption[] = [
  {
    id: 'preset:brand',
    label: 'IT Vũng Tàu',
    kind: 'preset',
    cssValue:
      'radial-gradient(circle at 14% 18%, rgba(94, 200, 87, 0.52) 0%, transparent 42%), radial-gradient(circle at 86% 14%, rgba(255, 193, 77, 0.44) 0%, transparent 40%), radial-gradient(circle at 72% 84%, rgba(56, 189, 248, 0.34) 0%, transparent 45%), linear-gradient(135deg, #0b1914 0%, #102026 48%, #1d1912 100%)',
  },
  {
    id: 'preset:ocean',
    label: 'Biển sâu',
    kind: 'preset',
    cssValue:
      'radial-gradient(circle at 20% 22%, rgba(56, 189, 248, 0.48) 0%, transparent 44%), radial-gradient(circle at 82% 28%, rgba(99, 102, 241, 0.42) 0%, transparent 42%), radial-gradient(circle at 48% 85%, rgba(45, 212, 191, 0.32) 0%, transparent 48%), linear-gradient(140deg, #07131e 0%, #0d2238 52%, #11182c 100%)',
  },
  {
    id: 'preset:sunset',
    label: 'Hoàng hôn',
    kind: 'preset',
    cssValue:
      'radial-gradient(circle at 16% 24%, rgba(251, 146, 60, 0.46) 0%, transparent 44%), radial-gradient(circle at 84% 18%, rgba(244, 114, 182, 0.38) 0%, transparent 42%), radial-gradient(circle at 52% 88%, rgba(250, 204, 21, 0.28) 0%, transparent 46%), linear-gradient(135deg, #1f1315 0%, #2a1826 50%, #161824 100%)',
  },
  {
    id: 'preset:aurora',
    label: 'Cực quang',
    kind: 'preset',
    cssValue:
      'radial-gradient(circle at 18% 72%, rgba(52, 211, 153, 0.42) 0%, transparent 46%), radial-gradient(circle at 76% 22%, rgba(167, 139, 250, 0.42) 0%, transparent 44%), radial-gradient(circle at 50% 42%, rgba(56, 189, 248, 0.28) 0%, transparent 42%), linear-gradient(145deg, #090f1a 0%, #12172a 52%, #0c1f1d 100%)',
  },
]

export const ASSET_GLASS_BACKGROUNDS: GlassBackgroundOption[] = Object.entries(ASSET_MODULES)
  .sort(([a], [b]) => a.localeCompare(b, 'vi'))
  .map(([path, url]) => ({
    id: `asset:${path.split('/').pop() ?? path}`,
    label: formatAssetLabel(path),
    kind: 'asset',
    cssValue: toSafeCssUrl(url),
  }))

export const GLASS_BACKGROUNDS: GlassBackgroundOption[] = [
  ...ASSET_GLASS_BACKGROUNDS,
  ...PRESET_GLASS_BACKGROUNDS,
]

export const DEFAULT_GLASS_BACKGROUND_ID = GLASS_BACKGROUNDS[0].id

const isValidTheme = (value: string | null): value is Theme =>
  value === 'light' || value === 'dark' || value === 'glass'

const resolveGlassBackground = (id: string | null | undefined): GlassBackgroundOption =>
  GLASS_BACKGROUNDS.find((item) => item.id === id) ?? GLASS_BACKGROUNDS[0]

const emitThemeChange = () => {
  window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT))
}

// localStorage có thể ném lỗi (chế độ riêng tư, người dùng chặn dữ liệu trang web).
// getSavedTheme chạy ngay lúc khởi động nên nếu không bắt lỗi thì cả ứng dụng sẽ không hiển thị được.
export function getSavedTheme(): Theme {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY)
    return isValidTheme(saved) ? saved : 'dark'
  } catch {
    return 'dark'
  }
}

export function getSavedGlassBackground(): string {
  try {
    const saved = window.localStorage.getItem(GLASS_BG_STORAGE_KEY)
    return resolveGlassBackground(saved).id
  } catch {
    return DEFAULT_GLASS_BACKGROUND_ID
  }
}

function setDocumentGlassBackground(id: string) {
  const option = resolveGlassBackground(id)
  document.documentElement.style.setProperty('--glass-bg-image', option.cssValue)
  document.documentElement.dataset.glassBg = option.id
}

export function initTheme(): Theme {
  const theme = getSavedTheme()
  const bgId = getSavedGlassBackground()
  document.documentElement.dataset.theme = theme
  setDocumentGlassBackground(bgId)
  return theme
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme
  if (theme === 'glass') {
    setDocumentGlassBackground(getSavedGlassBackground())
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Không lưu được lựa chọn giao diện: vẫn áp dụng cho phiên hiện tại
  }
  emitThemeChange()
}

export function applyGlassBackground(id: string) {
  const option = resolveGlassBackground(id)
  setDocumentGlassBackground(option.id)
  try {
    window.localStorage.setItem(GLASS_BG_STORAGE_KEY, option.id)
  } catch {
    // Không lưu được lựa chọn nền: vẫn áp dụng cho phiên hiện tại
  }
  emitThemeChange()
}

export function subscribeThemeChange(callback: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) {
      document.documentElement.dataset.theme = getSavedTheme()
      callback()
    } else if (event.key === GLASS_BG_STORAGE_KEY) {
      setDocumentGlassBackground(getSavedGlassBackground())
      callback()
    }
  }
  window.addEventListener(THEME_CHANGE_EVENT, callback)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(THEME_CHANGE_EVENT, callback)
    window.removeEventListener('storage', onStorage)
  }
}
