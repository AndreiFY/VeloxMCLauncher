import { BRAND_COLORS } from '@shared/settings'

export const BRAND = BRAND_COLORS

export function applyAccent(primary: string, secondary: string): void {
  const root = document.documentElement.style
  root.setProperty('--accent', primary)
  root.setProperty('--accent-2', secondary)
}
