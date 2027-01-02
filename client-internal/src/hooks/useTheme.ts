import { useCallback, useEffect, useState } from 'react'
import {
  GLASS_BACKGROUNDS,
  applyGlassBackground,
  applyTheme,
  getSavedGlassBackground,
  subscribeThemeChange,
  type Theme,
} from '../utils/theme'

const readDocumentTheme = (): Theme => {
  const value = document.documentElement.dataset.theme
  return value === 'light' || value === 'glass' ? value : 'dark'
}

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(readDocumentTheme)
  const [glassBackgroundId, setGlassBackgroundId] = useState<string>(getSavedGlassBackground)

  useEffect(() => {
    return subscribeThemeChange(() => {
      setThemeState(readDocumentTheme())
      setGlassBackgroundId(document.documentElement.dataset.glassBg || getSavedGlassBackground())
    })
  }, [])

  const setTheme = useCallback((nextTheme: Theme) => {
    applyTheme(nextTheme)
  }, [])

  const toggleTheme = useCallback(() => {
    const current = readDocumentTheme()
    const nextTheme: Theme =
      current === 'light' ? 'dark' : current === 'dark' ? 'glass' : 'light'
    applyTheme(nextTheme)
  }, [])

  const setGlassBackground = useCallback((id: string) => {
    applyGlassBackground(id)
  }, [])

  return {
    theme,
    setTheme,
    toggleTheme,
    glassBackgroundId,
    setGlassBackground,
    glassBackgrounds: GLASS_BACKGROUNDS,
  }
}
