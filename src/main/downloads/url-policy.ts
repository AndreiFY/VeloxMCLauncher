export type UrlPolicy = (url: URL) => boolean

/**
 * Hosts launcher downloads may contact. Extend deliberately as features land (loaders, providers);
 * every addition should be justified by an official source.
 */
export const DEFAULT_ALLOWED_HOSTS: readonly string[] = [
  // Mojang / Minecraft
  'piston-meta.mojang.com',
  'piston-data.mojang.com',
  'launchermeta.mojang.com',
  'launcher.mojang.com',
  'libraries.minecraft.net',
  'resources.download.minecraft.net',
  // Loaders
  'meta.fabricmc.io',
  'maven.fabricmc.io',
  'meta.quiltmc.org',
  'maven.quiltmc.org',
  'maven.minecraftforge.net',
  'files.minecraftforge.net',
  'maven.neoforged.net',
  // Content providers
  'cdn.modrinth.com',
  'edge.forgecdn.net',
  'mediafilez.forgecdn.net',
  // Java runtimes (Adoptium redirects to GitHub release storage)
  'api.adoptium.net',
  'github.com',
  'release-assets.githubusercontent.com',
  'objects.githubusercontent.com'
]

/** HTTPS only, no embedded credentials, host must be in the allowlist (exact match or subdomain). */
export function createUrlPolicy(allowedHosts: readonly string[] = DEFAULT_ALLOWED_HOSTS): UrlPolicy {
  return (url) =>
    url.protocol === 'https:' &&
    url.username === '' &&
    url.password === '' &&
    allowedHosts.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))
}
