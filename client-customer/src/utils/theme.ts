export type Theme = 'dark' | 'light'

const THEME_STORAGE_KEY = 'it-vungtau-theme'

export function getSavedTheme(): Theme {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Bỏ qua khi trình duyệt chặn localStorage
  }
}
