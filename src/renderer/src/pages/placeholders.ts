export interface PlaceholderInfo {
  path: string
  title: string
  subtitle: string
  phase: string
  needs: string
}

/** Sections whose backend does not exist yet. They state so plainly and offer no dead controls. */
export const PLACEHOLDERS: readonly PlaceholderInfo[] = [
  { path: '/instances', title: 'Instances', subtitle: 'Independent Minecraft setups', phase: 'Phase 2–3', needs: 'the instance filesystem layout and the Minecraft engine' },
  { path: '/modpacks', title: 'Modpacks', subtitle: 'Browse and install modpacks', phase: 'Phase 5', needs: 'the Modrinth and CurseForge provider adapters' },
  { path: '/mods', title: 'Mods', subtitle: 'Manage mods per instance', phase: 'Phase 5', needs: 'instances, loaders and provider adapters' },
  { path: '/accounts', title: 'Accounts', subtitle: 'Microsoft and offline profiles', phase: 'Phase 4', needs: 'secure credential storage and the Microsoft auth flow' },
  { path: '/servers', title: 'Servers', subtitle: 'Save and join Minecraft servers', phase: 'Phase 6', needs: 'persistence and a real server status query' },
  { path: '/screenshots', title: 'Screenshots', subtitle: 'Screenshots from your instances', phase: 'Phase 6', needs: 'instances to scan' },
  { path: '/downloads', title: 'Downloads', subtitle: 'Progress of installs and updates', phase: 'Phase 2', needs: 'the download manager' }
]
