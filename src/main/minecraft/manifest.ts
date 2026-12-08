import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { z } from 'zod'
import { VersionTypeSchema, type VersionList } from '@shared/versions'
import { UserFacingError } from '../app/errors'
import { log } from '../app/logger'
import type { JsonFetcher } from '../net/fetch-json'

export const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'

const ManifestSchema = z.object({
  latest: z.object({ release: z.string(), snapshot: z.string() }),
  versions: z.array(
    z.object({
      id: z.string(),
      type: VersionTypeSchema,
      url: z.url(),
      releaseTime: z.string(),
      sha1: z.string().regex(/^[0-9a-f]{40}$/)
    })
  )
})
type Manifest = z.infer<typeof ManifestSchema>
export type ManifestEntry = Manifest['versions'][number]

const TTL_MS = 10 * 60 * 1000

/** Official Mojang version manifest, cached in memory and on disk (used when offline). */
export class VersionManifestService {
  private memory: { at: number; manifest: Manifest } | null = null

  constructor(
    private readonly fetchJson: JsonFetcher,
    private readonly cacheFile: string,
    private readonly url: string = MANIFEST_URL
  ) {}

  async list(refresh = false): Promise<VersionList> {
    const { manifest, stale } = await this.load(refresh)
    return {
      latest: manifest.latest,
      versions: manifest.versions.map(({ id, type, releaseTime }) => ({ id, type, releaseTime })),
      stale
    }
  }

  /** Throws a user-facing error if the id is not an official Minecraft version. */
  async find(id: string): Promise<ManifestEntry> {
    const { manifest } = await this.load(false)
    const entry = manifest.versions.find((v) => v.id === id)
    if (!entry) throw new UserFacingError(`"${id}" is not an official Minecraft version`)
    return entry
  }

  private async load(refresh: boolean): Promise<{ manifest: Manifest; stale: boolean }> {
    if (!refresh && this.memory && Date.now() - this.memory.at < TTL_MS) return { manifest: this.memory.manifest, stale: false }
    try {
      const manifest = await this.fetchJson(this.url, ManifestSchema)
      this.memory = { at: Date.now(), manifest }
      this.writeCache(manifest)
      return { manifest, stale: false }
    } catch (error) {
      const cached = this.readCache()
      if (!cached) throw error
      log.warn('manifest.using_stale_cache', { error: String(error) })
      this.memory = { at: Date.now() - TTL_MS + 30_000, manifest: cached } // retry the network soon
      return { manifest: cached, stale: true }
    }
  }

  private readCache(): Manifest | null {
    try {
      const parsed = ManifestSchema.safeParse(JSON.parse(readFileSync(this.cacheFile, 'utf8')))
      return parsed.success ? parsed.data : null
    } catch {
      return null
    }
  }

  private writeCache(manifest: Manifest): void {
    try {
      mkdirSync(dirname(this.cacheFile), { recursive: true })
      const tmp = `${this.cacheFile}.tmp`
      writeFileSync(tmp, JSON.stringify(manifest))
      renameSync(tmp, this.cacheFile)
    } catch (error) {
      log.warn('manifest.cache_write_failed', { error: String(error) })
    }
  }
}
