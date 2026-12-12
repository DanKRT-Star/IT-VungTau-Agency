export type Theme = 'dark' | 'light'

const THEME_STORAGE_KEY = 'it-vungtau-theme'

export function getSavedTheme(): Theme {
  return window.localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark'
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme
  window.localStorage.setItem(THEME_STORAGE_KEY, theme)
}
