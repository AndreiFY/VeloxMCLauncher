import type { IconName } from '@/components/Icon'

export interface NavItem {
  path: string
  label: string
  icon: IconName
}

export const NAV_ITEMS: readonly NavItem[] = [
  { path: '/', label: 'Home', icon: 'home' },
  { path: '/instances', label: 'Instances', icon: 'instances' },
  { path: '/modpacks', label: 'Modpacks', icon: 'modpacks' },
  { path: '/mods', label: 'Mods', icon: 'mods' },
  { path: '/accounts', label: 'Accounts', icon: 'accounts' },
  { path: '/servers', label: 'Servers', icon: 'servers' },
  { path: '/screenshots', label: 'Screenshots', icon: 'screenshots' },
  { path: '/downloads', label: 'Downloads', icon: 'downloads' },
  { path: '/settings', label: 'Settings', icon: 'settings' }
]
