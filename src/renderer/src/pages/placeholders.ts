export interface PlaceholderInfo {
  path: string
  title: string
  subtitle: string
  phase: string
  needs: string
}

/** Sections whose backend does not exist yet. They state so plainly and offer no dead controls. */
export const PLACEHOLDERS: readonly PlaceholderInfo[] = [
  { path: '/modpacks', title: 'Modpacks', subtitle: 'Browse and install modpacks', phase: 'Phase 5', needs: 'the Modrinth and CurseForge provider adapters' },
  { path: '/mods', title: 'Mods', subtitle: 'Manage mods per instance', phase: 'Phase 5', needs: 'instances, loaders and provider adapters' },
  { path: '/accounts', title: 'Accounts', subtitle: 'Microsoft and offline profiles', phase: 'Phase 4', needs: 'the Microsoft auth flow (credential storage itself is ready)' },
  { path: '/servers', title: 'Servers', subtitle: 'Save and join Minecraft servers', phase: 'Phase 6', needs: 'a real server status query' },
  { path: '/screenshots', title: 'Screenshots', subtitle: 'Screenshots from your instances', phase: 'Phase 6', needs: 'instances to scan' },
]
