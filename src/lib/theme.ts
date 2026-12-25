import { useSyncExternalStore } from 'react'
import { getSettings, type Theme, THEMES, updateSettings, useSettings } from './settings'

export type { Theme }
export { THEMES }

const LIGHT_QUERY = '(prefers-color-scheme: light)'

export const THEME_SWATCHES: Record<'dark' | 'light', string[]> = {
  dark: ['#051f20', '#235347', '#8eb69b', '#daf1de'],
  light: ['#e6eff8', '#8fb2d6', '#2f5d8c', '#0f2a47'],
}

function systemLight() {
  return typeof matchMedia === 'function' && matchMedia(LIGHT_QUERY).matches
}

function subscribeSystem(onChange: () => void) {
  if (typeof matchMedia !== 'function') return () => {}
  const media = matchMedia(LIGHT_QUERY)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

export function resolveTheme(theme: Theme): 'dark' | 'light' {
  if (theme === 'system') return systemLight() ? 'light' : 'dark'
  return theme
}

let watching = false

export function applyTheme(theme: Theme = getSettings().interface.theme) {
  const mode = resolveTheme(theme)
  document.documentElement.classList.toggle('light', mode === 'light')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_SWATCHES[mode][0])
  if (!watching) {
    watching = true
    subscribeSystem(() => applyTheme())
  }
}

export function setTheme(theme: Theme) {
  return updateSettings({ interface: { theme } })
}

export function useTheme(): 'dark' | 'light' {
  const theme = useSettings().interface.theme
  useSyncExternalStore(subscribeSystem, systemLight)
  return resolveTheme(theme)
}
