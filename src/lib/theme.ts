import { useEffect, useState } from 'react'

export type Theme = 'campus' | 'crimson'
const KEY = 'ga-theme'
const listeners = new Set<(t: Theme) => void>()

export function getTheme(): Theme {
  try { return localStorage.getItem(KEY) === 'crimson' ? 'crimson' : 'campus' } catch { return 'campus' }
}

export function setTheme(t: Theme) {
  try { localStorage.setItem(KEY, t) } catch { /* private mode: still switch for this visit */ }
  const root = document.documentElement
  if (t === 'crimson') root.dataset.theme = 'crimson'
  else delete root.dataset.theme
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', t === 'crimson' ? '#06070B' : '#1E3A8A')
  listeners.forEach((f) => f(t))
}

export function useTheme() {
  const [theme, set] = useState<Theme>(getTheme)
  useEffect(() => { listeners.add(set); return () => { listeners.delete(set) } }, [])
  return { theme, toggle: () => setTheme(theme === 'crimson' ? 'campus' : 'crimson') }
}
