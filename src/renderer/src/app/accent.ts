/** Official VeloxMC brand colors. These are the defaults and can always be restored. */
export const BRAND = { primary: '#58D6FF', secondary: '#9DEAFF' } as const

const KEY = 'velox.accent'
const HEX = /^#[0-9a-f]{6}$/i

export interface Accent {
  primary: string
  secondary: string
}

export function loadAccent(): Accent {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Accent>
      if (parsed.primary && parsed.secondary && HEX.test(parsed.primary) && HEX.test(parsed.secondary)) {
        return { primary: parsed.primary, secondary: parsed.secondary }
      }
    }
  } catch {
    /* fall through to brand default */
  }
  return { ...BRAND }
}

export function applyAccent(accent: Accent): void {
  const root = document.documentElement.style
  root.setProperty('--accent', accent.primary)
  root.setProperty('--accent-2', accent.secondary)
}

export function saveAccent(accent: Accent): void {
  const isBrand = accent.primary === BRAND.primary && accent.secondary === BRAND.secondary
  if (isBrand) localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, JSON.stringify(accent))
  applyAccent(accent)
}

export function applyStoredAccent(): void {
  applyAccent(loadAccent())
}
